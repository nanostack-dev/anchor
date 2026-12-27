// Which browser tests a change needs. docs/development/browser-tests.md has
// the rules.
//
//   node e2e/browser/select.mjs --changed origin/main
//   node e2e/browser/select.mjs --all
//   node e2e/browser/select.mjs --check
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

export const repository = path.resolve(import.meta.dirname, "../..");
const FOLDER = "e2e/browser";
const SUFFIX = ".flow.yaml";

/** Code that every page or every test uses. */
export const SHARED = [
	"anchor-ui/src/{App,main,routeTree}.tsx",
	"anchor-ui/src/{routeTree.gen.ts,styles.css}",
	"anchor-ui/src/routes/{__root.tsx,routePaths.ts}",
	"anchor-ui/src/{client,context,hooks,lib,styles,utils}/**",
	"anchor-ui/src/components/{auth,brand,common,layout}/**",
	"anchor-ui/{index.html,package.json,vite.config.js}",
	"pnpm-{lock,workspace}.yaml",
	"apps/anchor/{go.mod,go.sum}",
	"apps/anchor/cmd/{app,http}/**",
	"apps/anchor/cmd/main.go",
	"apps/anchor/migrations/**",
	"apps/anchor/internal/{authz,db,middleware,security,session}/**",
	"apps/anchor/internal/api/{gen,impl,module,errors,api_utils,auth_api}.go",
	"apps/anchor/internal/service/{auth_service,jwt_helper,permission_base,tenant_service}.go",
	"apps/anchor/internal/{mapper,repository,service}/module.go",
	"apps/anchor/internal/service/{caches,errors,config/*}.go",
	`${FOLDER}/*.mjs`,
	`${FOLDER}/cli-checksums.txt`,
	// What run.mjs starts.
	"anchor-ui/scripts/{serve-e2e-full,e2e-runtime}.mjs",
	"anchor-ui/e2e/{runtime/**,support/fingerprint.ts}",
	".github/workflows/browser-tests.yml",
];
const PRODUCT = [
	"anchor-ui/src/{components,pages,routes}/**",
	"apps/anchor/internal/**",
];
/** The tests of the code. The app does not hold them, so they choose nothing. */
const CODE_TEST = /(_test\.go|\.(test|stories)\.tsx?)$/;
const NOT_PRODUCT =
	/(_test\.go|\.gen\.go|\/testdata\/.*|\.(test|stories|fixtures)\.tsx?|\.md|\.keep)$/;

/** `**` is any path, `*` stays in one folder, `{a,b}` is a choice. */
function matcher(glob) {
	const source = glob.replace(/\*\*|[*{},.+?^$()|[\]\\]/g, (token) => {
		if (token === "**") return ".*";
		if (token === "*") return "[^/]*";
		if (token === "{") return "(?:";
		if (token === "}") return ")";
		if (token === ",") return "|";
		return `\\${token}`;
	});
	const pattern = new RegExp(`^${source}$`);
	return (file) => pattern.test(file);
}
const matchesAny = (globs, file) => globs.some((glob) => matcher(glob)(file));

/** `true`, or the errors to allow, or `false` with the reason behind it. */
const PAGE_ERRORS =
	/^["']?fail_on_page_errors["']?\s*:\s*(true\b|false[ \t]+#.*\w|\{?\s*["']?allow["']?:)/m;

/**
 * The lines of the browser steps that pass when a script of the page fails. The
 * setting is off without its key, so a forgotten key hides a fault of the app.
 */
function linesThatIgnorePageErrors(text) {
	const lines = text.split(/\r?\n/);
	const indentOf = (line) => line.search(/\S/);
	const ignores = (line, index) => {
		const step = line.match(/(?:^\s*|[{,]\s*)["']?browser["']?\s*:(.*)$/);
		if (!step || line.trimStart().startsWith("#")) return false;
		// A step on one line has its keys there too.
		if (/^\s*[^\s#]/.test(step[1]))
			return !PAGE_ERRORS.test(step[1].replaceAll(/[{,]\s*/g, "\n"));
		const below = lines
			.slice(index + 1)
			.filter((next) => /^\s*[^\s#]/.test(next));
		const end = below.findIndex((next) => indentOf(next) <= indentOf(line));
		const keys = below.slice(0, end < 0 ? undefined : end);
		const depth = keys.length ? indentOf(keys[0]) : 0;
		return !PAGE_ERRORS.test(keys.map((key) => key.slice(depth)).join("\n"));
	};
	return lines.flatMap((line, index) =>
		ignores(line, index) ? index + 1 : [],
	);
}

/** The globs of a `# covers:` line. A comma inside braces ends no path. */
const globsOf = (line) =>
	line
		.split(/,(?![^{]*\})/)
		.map((glob) => glob.trim())
		.filter(Boolean);

/** The values that only this test reads: `<test>.values.json` beside it. */
export const valuesFile = (file) =>
	`${file.slice(0, -SUFFIX.length)}.values.json`;

/**
 * Reads the few keys that the choice needs. The CLI refuses an unknown key, so
 * `covers` and `main` are comments.
 * @param {[string, string][]} files path in the repository and text
 */
export function readFlows(files) {
	return files.map(([file, text]) => ({
		file,
		key: file.slice(FOLDER.length + 1, -SUFFIX.length),
		id: text.match(/^id:\s*["']?([\w-]+)/m)?.[1],
		isFunction: /^role:\s*["']?function\b/m.test(text),
		main: /^# main:\s*true\s*$/m.test(text),
		covers: [...text.matchAll(/^# covers:(.*)$/gm)].flatMap(([, line]) =>
			globsOf(line),
		),
		calls: [
			...text.matchAll(/(?:^|[{,])\s*module:[ \t]*["']?([\w./-]+)/gm),
		].map(([, reference]) => reference),
		ignoresPageErrors: linesThatIgnorePageErrors(text),
	}));
}

const functionNamed = (flows, reference) =>
	flows.find(
		(flow) =>
			flow.isFunction && (flow.id === reference || flow.key === reference),
	);

function reachedFunctions(flows, flow, seen = new Set()) {
	for (const reference of flow.calls) {
		const called = functionNamed(flows, reference);
		if (!called || seen.has(called.file)) continue;
		seen.add(called.file);
		reachedFunctions(flows, called, seen);
	}
	return seen;
}

/**
 * @param {ReturnType<typeof readFlows>} flows
 * @param {string[]} files changed paths in the repository
 */
export function chooseTests(flows, files, { all = false } = {}) {
	const changed = files.filter((file) => !CODE_TEST.test(file));
	const tests = flows.filter((flow) => !flow.isFunction);
	const shared = changed.find((file) => matchesAny(SHARED, file));
	const reasons = {};
	for (const flow of tests) {
		const reached = reachedFunctions(flows, flow);
		const used = changed.find((file) => reached.has(file));
		const covered = changed.find((file) => matchesAny(flow.covers, file));
		const own = [flow.file, valuesFile(flow.file)];
		const why = [
			all && "all tests were asked for",
			own.some((file) => changed.includes(file)) && "the test changed",
			used && `it uses ${used}`,
			covered && `it covers ${covered}`,
			flow.main && shared && `it is a main test, and ${shared} is shared code`,
		].filter(Boolean);
		if (why.length) reasons[flow.file] = why;
	}
	return {
		tests: Object.keys(reasons).sort(),
		reasons,
		uncovered: changed.filter(
			(file) =>
				matchesAny(PRODUCT, file) &&
				!NOT_PRODUCT.test(file) &&
				!matchesAny(SHARED, file) &&
				!tests.some((flow) => matchesAny(flow.covers, file)),
		),
	};
}

/** What is wrong with the files, so that a rename cannot end a test's cover. */
export function checkFlows(flows, repositoryFiles, shared = SHARED) {
	const isDead = (glob) => !repositoryFiles.some(matcher(glob));
	const problems = [];
	for (const flow of flows) {
		if (!flow.isFunction && !flow.covers.length)
			problems.push(`${flow.file}: no \`# covers:\` line`);
		for (const reference of flow.calls)
			if (!functionNamed(flows, reference))
				problems.push(
					`${flow.file}: calls ${reference}, which is no function in ${FOLDER}`,
				);
		for (const glob of flow.covers.filter(isDead))
			problems.push(`${flow.file}: \`# covers:\` ${glob} matches no file`);
		for (const line of flow.ignoresPageErrors)
			problems.push(
				`${flow.file}:${line}: the browser step ignores the errors of the page: add \`fail_on_page_errors: true\``,
			);
	}
	for (const glob of shared.filter(isDead))
		problems.push(`select.mjs: the shared path ${glob} matches no file`);
	return problems;
}

const list = (title, lines) =>
	lines.length ? [`${title}\n`, ...lines.map((line) => `- ${line}`), ""] : [];

/** The choice as Markdown, for a person. */
export function summary({ tests, reasons, uncovered }) {
	return [
		...(tests.length
			? list(
					"Browser tests of this change:",
					tests.map((file) => `\`${file}\`: ${reasons[file].join("; ")}`),
				)
			: ["No browser test covers this change, so none runs.", ""]),
		...list(
			"Changed product files that no browser test covers:",
			uncovered.map((file) => `\`${file}\``),
		),
	].join("\n");
}

const git = (cwd, ...args) =>
	execFileSync("git", args, {
		cwd,
		encoding: "utf8",
		maxBuffer: 256 * 1024 * 1024,
	});
const paths = (output) => output.split("\0").filter(Boolean);

/** What the branch changed since it left `base`, open edits included. */
export function changedSince(base, cwd = repository) {
	const start = git(cwd, "merge-base", base, "HEAD").trim();
	return [
		...new Set([
			...paths(git(cwd, "diff", "--name-only", "--no-renames", "-z", start)),
			...paths(git(cwd, "ls-files", "--others", "--exclude-standard", "-z")),
		]),
	].sort();
}

function repositoryFiles() {
	const listed = git(
		repository,
		...["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
	);
	const deleted = new Set(
		paths(git(repository, "ls-files", "--deleted", "-z")),
	);
	return paths(listed).filter((file) => !deleted.has(file));
}

const isFlow = (file) => file.startsWith(`${FOLDER}/`) && file.endsWith(SUFFIX);

/** The flow files of this checkout. */
export const loadFlows = (files = repositoryFiles()) =>
	readFlows(
		files
			.filter(isFlow)
			.map((file) => [file, readFileSync(path.join(repository, file), "utf8")]),
	);

function main() {
	const { values } = parseArgs({
		options: {
			changed: { type: "string" },
			all: { type: "boolean" },
			check: { type: "boolean" },
		},
	});
	const files = repositoryFiles();
	const flows = loadFlows(files);
	if (values.check) {
		const problems = checkFlows(flows, files);
		for (const problem of problems) console.error(problem);
		if (problems.length) process.exitCode = 1;
		else console.log(`${flows.length} flow files are in order.`);
		return;
	}
	if (!values.changed && !values.all)
		throw new Error("Give --changed <base>, --all or --check.");
	const changed = values.changed ? changedSince(values.changed) : [];
	const choice = chooseTests(flows, changed, { all: values.all });
	console.log(JSON.stringify(choice, null, 2));
	if (process.env.GITHUB_STEP_SUMMARY)
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary(choice)}\n`);
}

if (realpathSync(process.argv[1]) === import.meta.filename) main();
