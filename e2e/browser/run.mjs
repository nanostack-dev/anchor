// Runs browser tests on this machine against the app of this checkout.
// docs/development/browser-tests.md says how. No test, no app: the choice
// comes first.
//
//   node e2e/browser/run.mjs --changed origin/main
//   node e2e/browser/run.mjs e2e/browser/sign-in.flow.yaml
//   node e2e/browser/run.mjs --all
//
// Exit codes are those of `echopoint flow run`: 0 passed, 1 a test failed,
// 2 cancelled, 3 cannot run, 4 time over.
import { spawn, spawnSync } from "node:child_process";
import {
	closeSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { echopointCli } from "./cli.mjs";
import {
	changedSince,
	chooseTests,
	loadFlows,
	repository,
	summary,
	valuesFile,
} from "./select.mjs";

const frontend = path.join(repository, "anchor-ui");
const local = path.join(frontend, "e2e/runtime/.local");
const results = path.join(import.meta.dirname, "results");
const inRepository = (file) => path.relative(repository, file);

const CANCELLED = 2;
const CANNOT_RUN = 3;
// The start of the app takes up to 200 s on a CI runner, as in
// playwright.app.config.ts.
const START_TIMEOUT_MS = 420_000;
const STOP_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
// For all tests together, not for each one.
const TESTS_TIMEOUT = "15m";

/** What the tests and their functions read as {{name}}, here and on dev. */
export function inputsOf({ appURL, owner, products, mailServer, own = [] }) {
	const values = {
		anchorAppUrl: appURL,
		// The app of this checkout calls its API below its own address.
		nanostackBaseUrl: appURL,
		nanostackProductId: products[0],
		anchorSharedProductId: products[1],
		email: owner.email,
		// Only here: dev has no such mail server.
		mailpitUrl: mailServer.url,
		mailHost: "127.0.0.1",
		mailPort: mailServer.port,
	};
	for (const more of own)
		for (const [name, value] of Object.entries(more)) {
			if (name in values)
				throw new Error(`Two values have the name ${name}. Rename one.`);
			values[name] = value;
		}
	return { values, secrets: { password: owner.password } };
}

/** Asks the API of the app and refuses another status than the expected one. */
export async function ask(
	{ appURL, token },
	{ route, body, status = 201 },
	fetchImpl = fetch,
) {
	const response = await fetchImpl(`${appURL}/v1/${route}`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	const text = await response.text();
	if (response.status !== status)
		throw new Error(
			`POST /v1/${route} answered ${response.status}: ${text.slice(0, 500)}`,
		);
	return JSON.parse(text);
}

/**
 * What dev has before a test starts: an administrator, and two products that
 * are Protected. The tests refuse to start without them.
 */
export async function setUpPlatform({ appURL, owner }, fetchImpl = fetch) {
	const { accessToken: token } = await ask(
		{ appURL },
		{
			route: "auth/register",
			body: { ...owner, tenant_name: "Browser tests" },
			status: 200,
		},
		fetchImpl,
	);
	const products = [];
	for (const name of ["Shared product 1", "Shared product 2"]) {
		const { id } = await ask(
			{ appURL, token },
			{ route: "products", body: { name, config: { protected: true } } },
			fetchImpl,
		);
		products.push(id);
	}
	return products;
}

/**
 * Private addresses are refused, as in a deployment. Playwright allows them:
 * its tests send mail and events to this machine.
 */
export const appEnvironment = (env, port) => ({
	...env,
	E2E_PORT: String(port),
	E2E_REQUIRE_FRESH: "1",
	INTEGRATION_ALLOW_PRIVATE_HOSTS: "false",
	EVENTS_ALLOW_PRIVATE_ENDPOINTS: "false",
});

/**
 * The app refuses private addresses, and a test checks that. The local mail
 * server has one, so the tests that read it run after the others, on an API
 * that allows private mail servers.
 */
export function inTurns(tests, textOf) {
	const readsMail = (file) => textOf(file).includes("{{mailpitUrl}}");
	return {
		refused: tests.filter((file) => !readsMail(file)),
		allowed: tests.filter(readsMail),
	};
}

export const hideSecrets = (text, secrets) =>
	secrets
		.filter(Boolean)
		.sort((a, b) => b.length - a.length)
		.reduce((hidden, secret) => hidden.replaceAll(secret, "***"), text);

/** Waits for the app. `ended` resolves with the exit code of its process. */
export async function waitReady({ url, ended, timeout, signal, onWait }) {
	let exit;
	ended.then((code) => {
		exit = { code };
	});
	const deadline = Date.now() + timeout;
	while (Date.now() < deadline) {
		signal.throwIfAborted();
		onWait?.();
		if (exit)
			throw new Error(`The app ended with ${exit.code} before it was ready.`);
		const response = await fetch(url, {
			signal: AbortSignal.timeout(2000),
		}).catch(() => undefined);
		if (response?.ok) return;
		await delay(500);
	}
	throw new Error(`The app was not ready after ${timeout / 1000} s.`);
}

/** Says at once what to do when Docker is missing or does not run. */
export function assertDocker(run = spawnSync) {
	const { error, status } = run("docker", ["info"], {
		stdio: "ignore",
		timeout: 20_000,
	});
	if (error?.code === "ENOENT")
		throw new Error(
			"The app needs Docker, and there is no docker command here. Install Docker with Compose.",
		);
	if (error || status !== 0)
		throw new Error(
			"The app needs Docker, and Docker does not answer. Start it and try again.",
		);
}

async function freePort() {
	const server = createServer();
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	const { port } = server.address();
	await new Promise((resolve) => server.close(resolve));
	return port;
}

const exitOf = (child) =>
	new Promise((resolve) => {
		child.once("error", (error) => {
			console.error(error.message);
			resolve(CANNOT_RUN);
		});
		child.once("close", (code, signal) => resolve(code ?? signal));
	});

const e2eRuntime = (command, env = process.env) =>
	exitOf(
		spawn(process.execPath, ["scripts/e2e-runtime.mjs", command], {
			cwd: frontend,
			env,
			stdio: ["ignore", "ignore", "inherit"],
			detached: true,
		}),
	);

/** Starts the app with the script of Playwright. Its output goes to a file. */
async function startApp(signal) {
	const port = await freePort();
	const logFile = path.join(results, "app.log");
	const log = openSync(logFile, "w", 0o600);
	// A process group of its own: Ctrl-C must reach only this script, which
	// then stops the app in order.
	const child = spawn(process.execPath, ["scripts/serve-e2e-full.mjs"], {
		cwd: frontend,
		detached: true,
		stdio: ["ignore", log, log],
		env: appEnvironment(process.env, port),
	});
	closeSync(log);
	const ended = exitOf(child);
	let shown = 0;
	const showProgress = () => {
		const lines = readFileSync(logFile, "utf8").split("\n").slice(0, -1);
		for (const line of lines.slice(shown))
			if (line.startsWith("[E2E startup]")) console.error(line);
		shown = lines.length;
	};
	const stop = async () => {
		child.kill("SIGTERM");
		const late = delay(STOP_TIMEOUT_MS, "late", { ref: false });
		if ((await Promise.race([ended, late])) === "late") child.kill("SIGKILL");
		// The app stops its own containers. This finishes what a killed one left.
		await e2eRuntime("stop");
		return (await e2eRuntime("verify-stopped")) === 0;
	};
	const appURL = `http://127.0.0.1:${port}`;
	const ready = waitReady({
		url: `${appURL}/__e2e/ready`,
		ended,
		timeout: START_TIMEOUT_MS,
		signal,
		onWait: showProgress,
	}).catch((error) => {
		const tail = readFileSync(logFile, "utf8").trimEnd().split("\n").slice(-20);
		if (!signal.aborted) console.error(tail.join("\n"));
		throw error;
	});
	const allowPrivateMailServers = async () => {
		const env = {
			...appEnvironment(process.env, port),
			INTEGRATION_ALLOW_PRIVATE_HOSTS: "true",
		};
		if ((await e2eRuntime("restart-api", env)) !== 0)
			throw new Error("The API did not start again for the mail tests.");
	};
	return { child, appURL, ready, allowPrivateMailServers, stop };
}

/**
 * A flow file can ask for a video of its own. CI uploads the results, and a
 * video covers no secret, so it stays only when the caller gave --video.
 */
export function deleteVideos(directory) {
	for (const file of readdirSync(directory, { recursive: true }))
		if (/\.(mp4|gif)$/.test(file)) rmSync(path.join(directory, file));
}

/**
 * Runs the CLI, which says what failed, also on the page of a CI job. Values
 * and secrets are in files that only we can read.
 */
async function runTests({ cli, tests, inputs, video, parallel, signal }) {
	signal.throwIfAborted();
	const folder = mkdtempSync(path.join(tmpdir(), "browser-tests-"));
	try {
		const write = (name, content) => {
			const file = path.join(folder, name);
			writeFileSync(file, JSON.stringify(content), { mode: 0o600 });
			return file;
		};
		const child = spawn(
			cli,
			[
				...["flow", "run", "--root", inRepository(import.meta.dirname)],
				...tests.flatMap((file) => ["-f", file]),
				...["--values-file", write("values.json", inputs.values)],
				...["--secrets-file", write("secrets.json", inputs.secrets)],
				...["--artifacts", inRepository(results)],
				...(video ? ["--video"] : []),
				...["--parallel", parallel, "--poll-timeout", TESTS_TIMEOUT],
			],
			// Its own group, for the same reason as the app.
			{
				cwd: repository,
				detached: true,
				stdio: ["ignore", "ignore", "inherit"],
			},
		);
		signal.addEventListener("abort", () => child.kill("SIGINT"));
		const code = await exitOf(child);
		return Number.isInteger(code) ? code : CANNOT_RUN;
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** CI uploads the results, so the log of the API goes there without secrets. */
function keepApiLog(directory) {
	const read = (name) => readFileSync(path.join(directory, name), "utf8");
	const secrets = readdirSync(directory, { withFileTypes: true })
		.filter((entry) => entry.isFile() && !/\.(log|json)$/.test(entry.name))
		.map((entry) => read(entry.name).trim());
	secrets.push(JSON.parse(read("owner.json")).password);
	writeFileSync(
		path.join(results, "api.log"),
		hideSecrets(read("api.log"), secrets),
		{ mode: 0o600 },
	);
}

const readJSON = (file) => JSON.parse(readFileSync(file, "utf8"));

/** The browser tests of `tests`, on an app that lives as long as they do. */
async function runOnLocalApp({ tests, video, keep, parallel, signal }) {
	assertDocker();
	for (const name of ["runtime.json", "startup.json"])
		if (existsSync(path.join(local, name)))
			throw new Error(
				"The E2E app of this checkout runs already, or was not stopped. Close it, or run: (cd anchor-ui && node scripts/e2e-runtime.mjs stop)",
			);
	const cli = await echopointCli();
	rmSync(results, { recursive: true, force: true });
	mkdirSync(results, { recursive: true, mode: 0o700 });

	let started = performance.now();
	const seconds = () => {
		const passed = Math.round((performance.now() - started) / 1000);
		started = performance.now();
		return `${passed} s`;
	};
	const app = await startApp(signal);
	let code = CANNOT_RUN;
	let kept = false;
	try {
		await app.ready;
		console.error(`The app of this checkout was ready after ${seconds()}.`);
		const { directory, mailpitURL, smtpPort } = readJSON(
			path.join(local, "runtime.json"),
		);
		const owner = readJSON(path.join(directory, "owner.json"));
		try {
			const inputs = inputsOf({
				appURL: app.appURL,
				owner,
				products: await setUpPlatform({ appURL: app.appURL, owner }),
				mailServer: { url: mailpitURL, port: smtpPort },
				own: tests
					.map((file) => path.join(repository, valuesFile(file)))
					.filter((file) => existsSync(file))
					.map(readJSON),
			});
			const run = (tests) =>
				runTests({ cli, tests, inputs, video, parallel, signal });
			const { refused, allowed } = inTurns(tests, (file) =>
				readFileSync(path.join(repository, file), "utf8"),
			);
			code = refused.length ? await run(refused) : 0;
			if (allowed.length && !signal.aborted) {
				await app.allowPrivateMailServers();
				code = (await run(allowed)) || code;
			}
		} finally {
			if (!video) deleteVideos(results);
			keepApiLog(directory);
		}
		if (signal.aborted) code = CANCELLED;
		console.error(`The tests took ${seconds()}.`);
		if (code !== 0)
			console.error(`Pictures and logs: ${inRepository(results)}`);
		if (keep && !signal.aborted) {
			kept = true;
			app.child.unref();
			console.error(
				`The app stays at ${app.appURL}. Stop it with: kill ${app.child.pid}`,
			);
		}
	} finally {
		if (!kept) {
			seconds();
			const clean = await app.stop();
			console.error(`The app stopped in ${seconds()}.`);
			if (!clean) code ||= CANNOT_RUN;
		}
	}
	return code;
}

function testsOf({ values, positionals }) {
	const flows = loadFlows();
	if (positionals.length)
		return positionals.map((given) => {
			const file = inRepository(path.resolve(given));
			if (!flows.some((flow) => flow.file === file && !flow.isFunction))
				throw new Error(`${file} is no browser test.`);
			return file;
		});
	if (!values.changed && !values.all)
		throw new Error("Give test files, --changed <base> or --all.");
	const choice = chooseTests(
		flows,
		values.changed ? changedSince(values.changed) : [],
		{ all: values.all },
	);
	console.log(summary(choice));
	return choice.tests;
}

async function main() {
	const args = parseArgs({
		allowPositionals: true,
		options: {
			changed: { type: "string" },
			all: { type: "boolean" },
			video: { type: "boolean" },
			keep: { type: "boolean" },
			parallel: { type: "string", default: "4" },
		},
	});
	const tests = testsOf(args);
	if (!tests.length) return 0;
	const { video, keep, parallel } = args.values;
	const cancelled = new AbortController();
	for (const signal of ["SIGINT", "SIGTERM"])
		process.on(signal, () => cancelled.abort());
	try {
		const { signal } = cancelled;
		return await runOnLocalApp({ tests, video, keep, parallel, signal });
	} catch (error) {
		if (cancelled.signal.aborted) return CANCELLED;
		throw error;
	}
}

if (realpathSync(process.argv[1]) === import.meta.filename)
	main().then(
		(code) => process.exit(code),
		(error) => {
			console.error(error.message);
			process.exit(CANNOT_RUN);
		},
	);
