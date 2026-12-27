// The release of echopoint-cli that runs the flow files. It is public, so no
// token is needed; CI sends its own all the same, because GitHub slows down
// downloads without one. `cli-checksums.txt` is the checksums.txt of the release: it
// names the version and pins the content. `node cli.mjs` installs the CLI and
// prints its path; run.mjs does the same when it is missing.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const RELEASES =
	"https://github.com/nanostack-dev/echopoint-cli/releases/download";
const ATTEMPTS = 4;
const ARCHITECTURES = { x64: "amd64", arm64: "arm64" };

/** The archive for a machine: its version, name and SHA-256. */
export function archiveFor(checksums, platform, arch) {
	const system = `${platform}_${ARCHITECTURES[arch] ?? arch}`;
	for (const line of checksums.split("\n")) {
		const [sha256, name] = line.trim().split(/\s+/);
		const version = name?.match(/^echopoint_(.+)_([a-z]+_[a-z0-9]+)\.tar\.gz$/);
		if (version?.[2] === system) return { version: version[1], name, sha256 };
	}
	throw new Error(`cli-checksums.txt has no archive for ${system}`);
}

async function download({ version, name, sha256 }) {
	const token = process.env.GITHUB_TOKEN;
	const response = await fetch(`${RELEASES}/v${version}/${name}`, {
		headers: token ? { Authorization: `Bearer ${token}` } : {},
		signal: AbortSignal.timeout(120_000),
	});
	if (!response.ok) throw new Error(`${name} answered ${response.status}`);
	const archive = Buffer.from(await response.arrayBuffer());
	const found = createHash("sha256").update(archive).digest("hex");
	if (found !== sha256)
		throw new Error(`${name} has the SHA-256 ${found}, not ${sha256}`);
	return archive;
}

/** The path of the CLI: ECHOPOINT_CLI, or the pinned release. */
export async function echopointCli() {
	if (process.env.ECHOPOINT_CLI) return path.resolve(process.env.ECHOPOINT_CLI);
	const archive = archiveFor(
		readFileSync(path.join(import.meta.dirname, "cli-checksums.txt"), "utf8"),
		process.platform,
		process.arch,
	);
	const folder = path.join(import.meta.dirname, ".cli", archive.version);
	const binary = path.join(folder, "echopoint");
	if (existsSync(binary)) return binary;
	let content;
	for (let attempt = 1; !content; attempt++) {
		try {
			content = await download(archive);
		} catch (error) {
			if (attempt === ATTEMPTS)
				throw new Error(`echopoint-cli: ${error.message}`);
			await delay(1000 * 2 ** attempt);
		}
	}
	const partial = `${folder}.${process.pid}`;
	mkdirSync(partial, { recursive: true });
	try {
		const file = path.join(partial, archive.name);
		writeFileSync(file, content);
		const { status } = spawnSync(
			"tar",
			["-xzf", file, "-C", partial, "echopoint"],
			{ stdio: "inherit" },
		);
		if (status !== 0)
			throw new Error(`echopoint-cli: ${archive.name} did not unpack`);
		mkdirSync(folder, { recursive: true });
		renameSync(path.join(partial, "echopoint"), binary);
	} finally {
		rmSync(partial, { recursive: true, force: true });
	}
	return binary;
}

if (realpathSync(process.argv[1]) === import.meta.filename)
	echopointCli().then(console.log, (error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
