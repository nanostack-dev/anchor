import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { archiveFor } from "./cli.mjs";
import {
	appEnvironment,
	assertDocker,
	deleteVideos,
	hideSecrets,
	inTurns,
	inputsOf,
	setUpPlatform,
	waitReady,
} from "./run.mjs";

const appURL = "http://127.0.0.1:1";
const owner = { email: "owner@example.test", password: "a password" };
const products = ["prd_1", "prd_2"];
const mailServer = { url: "http://127.0.0.1:2", port: 3 };

test("the local stack gives the values that the stored tests read on dev", () => {
	assert.deepEqual(
		inputsOf({
			appURL,
			owner,
			products,
			mailServer,
			own: [{ body: "Hi {{ .name }}" }],
		}),
		{
			values: {
				anchorAppUrl: appURL,
				nanostackBaseUrl: appURL,
				nanostackProductId: "prd_1",
				anchorSharedProductId: "prd_2",
				email: "owner@example.test",
				mailpitUrl: "http://127.0.0.1:2",
				mailHost: "127.0.0.1",
				mailPort: 3,
				body: "Hi {{ .name }}",
			},
			secrets: { password: "a password" },
		},
	);
});

test("two values with one name stop the run, since one test would read the value of the other", () => {
	for (const own of [[{ body: "a" }, { body: "b" }], [{ email: "a" }]])
		assert.throws(
			() => inputsOf({ appURL, owner, products, mailServer, own }),
			/Two values have the name (body|email)/,
		);
});

test("the platform gets an administrator and two products that are Protected", async () => {
	const asked = [];
	const answers = [
		[200, { accessToken: "token" }],
		[201, { id: "prd_1" }],
		[201, { id: "prd_2" }],
	];
	const answer = async (url, { headers, body }) => {
		asked.push([url, headers.Authorization, JSON.parse(body)]);
		const [status, json] = answers.shift();
		return new Response(JSON.stringify(json), { status });
	};
	assert.deepEqual(await setUpPlatform({ appURL, owner }, answer), products);
	const product = (name) => [
		`${appURL}/v1/products`,
		"Bearer token",
		{ name, config: { protected: true } },
	];
	assert.deepEqual(asked, [
		[
			`${appURL}/v1/auth/register`,
			undefined,
			{ ...owner, tenant_name: "Browser tests" },
		],
		product("Shared product 1"),
		product("Shared product 2"),
	]);
});

test("a refused request says which one and why", async () => {
	await assert.rejects(
		setUpPlatform(
			{ appURL, owner },
			async () => new Response('{"errors":["no"]}', { status: 400 }),
		),
		/POST \/v1\/auth\/register answered 400: \{"errors":\["no"\]\}/,
	);
});

test("the app refuses private addresses as a deployment does, whatever the caller has set", () => {
	assert.deepEqual(
		appEnvironment({ A: "b", EVENTS_ALLOW_PRIVATE_ENDPOINTS: "true" }, 8080),
		{
			A: "b",
			E2E_PORT: "8080",
			E2E_REQUIRE_FRESH: "1",
			INTEGRATION_ALLOW_PRIVATE_HOSTS: "false",
			EVENTS_ALLOW_PRIVATE_ENDPOINTS: "false",
		},
	);
});

test("a test that reads the local mail server gets a turn of its own", () => {
	const flows = { a: "{{anchorAppUrl}}", b: "{{mailpitUrl}}", c: "" };
	assert.deepEqual(
		inTurns(["a", "b", "c"], (file) => flows[file]),
		{ refused: ["a", "c"], allowed: ["b"] },
	);
});

test("a missing Docker and one that does not run are told apart", () => {
	assert.throws(
		() => assertDocker(() => ({ error: { code: "ENOENT" }, status: null })),
		/no docker command here/,
	);
	assert.throws(() => assertDocker(() => ({ status: 1 })), /does not answer/);
	assert.doesNotThrow(() => assertDocker(() => ({ status: 0 })));
});

test("the videos of the tests go, the pictures and results stay", () => {
	const results = mkdtempSync(path.join(tmpdir(), "results-"));
	try {
		mkdirSync(path.join(results, "a"));
		for (const name of ["app.log", "a/run.mp4", "a/run.gif", "a/run-1.jpg"])
			writeFileSync(path.join(results, name), "");
		deleteVideos(results);
		assert.deepEqual(readdirSync(results, { recursive: true }).sort(), [
			"a",
			"a/run-1.jpg",
			"app.log",
		]);
	} finally {
		rmSync(results, { recursive: true });
	}
});

test("a log loses every secret of the run, also a long one that holds a short one", () => {
	assert.equal(
		hideSecrets("a=abc123 b=abc c= d", ["abc", "abc123", "", undefined]),
		"a=*** b=*** c= d",
	);
});

test("the wait for the app ends at once when its process ends", async () => {
	const child = spawn(process.execPath, ["-e", "process.exit(3)"]);
	const ended = new Promise((resolve) => child.once("exit", resolve));
	await assert.rejects(
		waitReady({
			url: "http://127.0.0.1:9/__e2e/ready",
			ended,
			timeout: 60_000,
			signal: new AbortController().signal,
		}),
		/ended with 3 before it was ready/,
	);
});

test("the pinned CLI has one archive for each machine that runs the tests", () => {
	const checksums = readFileSync(
		path.join(import.meta.dirname, "cli-checksums.txt"),
		"utf8",
	);
	const versions = new Set();
	for (const [platform, arch, name] of [
		["darwin", "arm64", "darwin_arm64"],
		["linux", "x64", "linux_amd64"],
		["linux", "arm64", "linux_arm64"],
	]) {
		const archive = archiveFor(checksums, platform, arch);
		assert.equal(archive.name, `echopoint_${archive.version}_${name}.tar.gz`);
		assert.match(archive.sha256, /^[0-9a-f]{64}$/);
		versions.add(archive.version);
	}
	assert.equal(versions.size, 1);
	assert.throws(
		() => archiveFor(checksums, "win32", "x64"),
		/no archive for win32_amd64/,
	);
});
