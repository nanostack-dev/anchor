import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
	changedSince,
	checkFlows,
	chooseTests,
	readFlows,
	summary,
} from "./select.mjs";

const flows = (files) =>
	readFlows(
		Object.entries(files).map(([name, text]) => [`e2e/browser/${name}`, text]),
	);

const PERSON = "6441e77c-5257-456c-ae1b-c27b9e5c004f";
const suite = flows({
	"roles.flow.yaml": `# covers: anchor-ui/src/components/product/roles/**, apps/anchor/internal/domain/product/role/*.go
# main: true
name: Roles
nodes:
  person:
    module: ${PERSON}
`,
	"mail.flow.yaml": `# covers: anchor-ui/src/{components,pages}/email/**, apps/anchor/internal/email/{service,renderer}/**
# covers: apps/anchor/internal/domain/email/**
name: Mail
description: "A text about module: something is no call."
nodes:
  make:
    module: functions/shop
  module:
    display_name: A step whose name is module
`,
	"functions/person.flow.yaml": `name: Person
role: function
id: ${PERSON}
nodes:
  login: {module: "functions/login"}
`,
	"functions/login.flow.yaml": "name: Login\nrole: function\nnodes: {}\n",
	"functions/shop.flow.yaml": "name: Shop\nrole: function\nnodes: {}\n",
});
const ROLES = "e2e/browser/roles.flow.yaml";
const MAIL = "e2e/browser/mail.flow.yaml";
const picks = (...changed) => chooseTests(suite, changed).tests;

test("a changed test runs, also when only its values changed", () => {
	const choice = chooseTests(suite, [MAIL]);
	assert.deepEqual(choice.tests, [MAIL]);
	assert.deepEqual(choice.reasons, { [MAIL]: ["the test changed"] });
	assert.deepEqual(picks("e2e/browser/mail.values.json"), [MAIL]);
});

test("a deleted test is ignored", () => {
	assert.deepEqual(picks("e2e/browser/gone.flow.yaml"), []);
});

test("a changed function runs each test that reaches it, by id, by path and through another function", () => {
	assert.deepEqual(picks("e2e/browser/functions/person.flow.yaml"), [ROLES]);
	assert.deepEqual(picks("e2e/browser/functions/shop.flow.yaml"), [MAIL]);
	const choice = chooseTests(suite, ["e2e/browser/functions/login.flow.yaml"]);
	assert.deepEqual(choice.tests, [ROLES]);
	assert.deepEqual(choice.reasons[ROLES], [
		"it uses e2e/browser/functions/login.flow.yaml",
	]);
});

test("a changed path runs the tests that cover it, and covers can repeat and hold a choice", () => {
	assert.deepEqual(picks("anchor-ui/src/components/product/roles/a.tsx"), [
		ROLES,
	]);
	for (const file of [
		"anchor-ui/src/components/email/a.tsx",
		"anchor-ui/src/pages/email/a.tsx",
		"apps/anchor/internal/email/renderer/deep/b.go",
		"apps/anchor/internal/domain/email/b.go",
	])
		assert.deepEqual(picks(file), [MAIL], file);
	assert.deepEqual(picks("apps/anchor/internal/email/other/b.go"), []);
});

test("one star stays in its folder", () => {
	const folder = "apps/anchor/internal/domain/product/role";
	assert.deepEqual(picks(`${folder}/a.go`), [ROLES]);
	assert.deepEqual(picks(`${folder}/deep/a.go`), []);
});

test("shared code also runs the main tests", () => {
	for (const file of [
		"anchor-ui/src/routeTree.tsx",
		"anchor-ui/src/client/types.gen.ts",
		"anchor-ui/src/context/product/ProductContext.tsx",
		"anchor-ui/src/components/layout/AppSidebar.tsx",
		"anchor-ui/index.html",
		"pnpm-lock.yaml",
		"apps/anchor/go.sum",
		"apps/anchor/cmd/http/openapi.yaml",
		"apps/anchor/migrations/000100_x.up.sql",
		"apps/anchor/internal/middleware/x.go",
		"apps/anchor/internal/service/auth_service.go",
		"apps/anchor/internal/service/module.go",
		"apps/anchor/internal/service/config/config.go",
		"e2e/browser/run.mjs",
		"e2e/browser/cli-checksums.txt",
		"anchor-ui/scripts/e2e-runtime.mjs",
		"anchor-ui/e2e/runtime/application.yaml",
		".github/workflows/browser-tests.yml",
	])
		assert.deepEqual(picks(file), [ROLES], file);
	assert.deepEqual(picks("anchor-ui/scripts/check-e2e.mjs"), []);
	assert.deepEqual(picks("pnpm-lock.yaml", MAIL), [MAIL, ROLES]);
});

test("the tests and stories of the code choose nothing", () => {
	assert.deepEqual(
		picks(
			"anchor-ui/src/components/product/roles/a.stories.tsx",
			"anchor-ui/src/lib/a.test.ts",
			"apps/anchor/internal/domain/product/role/a_test.go",
			"apps/anchor/internal/middleware/a_test.go",
		),
		[],
	);
});

test("documents choose nothing and are not reported", () => {
	assert.deepEqual(chooseTests(suite, ["docs/README.md", "README.md"]), {
		tests: [],
		reasons: {},
		uncovered: [],
	});
});

test("product files that no test covers are listed; tests, stories, generated and shared files are not", () => {
	assert.deepEqual(
		chooseTests(suite, [
			"anchor-ui/src/pages/products.tsx",
			"anchor-ui/src/pages/products.stories.tsx",
			"anchor-ui/src/pages/products.test.ts",
			"anchor-ui/src/components/email/page.tsx",
			"anchor-ui/src/components/layout/TopBar.tsx",
			"apps/anchor/internal/events/service.go",
			"apps/anchor/internal/events/service_test.go",
			"apps/anchor/internal/events/repo_base.gen.go",
			"clients/go/x.go",
		]).uncovered,
		[
			"anchor-ui/src/pages/products.tsx",
			"apps/anchor/internal/events/service.go",
		],
	);
});

test("all runs every test and no function", () => {
	assert.deepEqual(chooseTests(suite, [], { all: true }).tests, [MAIL, ROLES]);
});

test("the check accepts a suite whose globs match and whose functions exist", () => {
	const files = [
		"anchor-ui/src/components/product/roles/a.tsx",
		"apps/anchor/internal/domain/product/role/a.go",
		"anchor-ui/src/pages/email/a.tsx",
		"apps/anchor/internal/email/service/a.go",
		"apps/anchor/internal/domain/email/a.go",
	];
	assert.deepEqual(checkFlows(suite, files, []), []);
});

test("the check names a test without covers, a glob without a file and a function that is missing", () => {
	const broken = flows({
		"a.flow.yaml": "name: A\nnodes:\n  x: {module: functions/none}\n",
		"b.flow.yaml": "# covers: apps/nowhere/**\nname: B\n",
	});
	assert.deepEqual(checkFlows(broken, ["README.md"], ["migrations/**"]), [
		"e2e/browser/a.flow.yaml: no `# covers:` line",
		"e2e/browser/a.flow.yaml: calls functions/none, which is no function in e2e/browser",
		"e2e/browser/b.flow.yaml: `# covers:` apps/nowhere/** matches no file",
		"select.mjs: the shared path migrations/** matches no file",
	]);
});

test("the check names each browser step that ignores the errors of the page", () => {
	const problems = (...step) =>
		checkFlows(
			flows({
				"a.flow.yaml": ["# covers: a", "nodes:", "  x:", ...step].join("\n"),
			}),
			["a"],
			[],
		);
	const accepted = [
		["    browser:", "      fail_on_page_errors: true"],
		[
			"    browser:",
			"      base_url: x",
			"      fail_on_page_errors: true # all",
		],
		["    browser:", "      fail_on_page_errors: false # The page is broken."],
		["    browser:", '      fail_on_page_errors: {allow: ["Error: a"]}'],
		[
			"    browser:",
			"      fail_on_page_errors:",
			"        # The page is closed while it loads.",
			"        allow:",
			'          - "Error: a"',
		],
		["    browser: {base_url: x, fail_on_page_errors: true}"],
		["    browser :", "      fail_on_page_errors : true"],
		["    # The browser: a comment"],
		['    display_name: "In the browser: a name"'],
	];
	for (const step of accepted) assert.deepEqual(problems(...step), [], step[1]);
	const refused = [
		["    browser:", "      base_url: x", "    next: y"],
		["    browser:", "      # fail_on_page_errors: true", "      base_url: x"],
		// A reason is missing.
		["    browser:", "      fail_on_page_errors: false"],
		["    browser:", "      fail_on_page_errors:", "      base_url: x"],
		// The key of another step, and one that is too deep.
		[
			"    browser:",
			"  y:",
			"    browser2:",
			"      fail_on_page_errors: true",
		],
		["    browser:", "      a:", "        fail_on_page_errors: true"],
		["    browser: {base_url: x}"],
		["    browser :", "      base_url: x"],
		// A file with the line ends of Windows.
		["    browser:\r", "      base_url: x\r"],
	];
	for (const step of refused)
		assert.deepEqual(
			problems(...step),
			[
				"e2e/browser/a.flow.yaml:4: the browser step ignores the errors of the page: add `fail_on_page_errors: true`",
			],
			step.join("\n"),
		);
});

test("the summary says that nothing was chosen, and names what no test covers", () => {
	const text = summary({ tests: [], reasons: {}, uncovered: ["a.tsx"] });
	assert.match(text, /No browser test covers this change/);
	assert.match(text, /a\.tsx/);
});

test("a branch gives its commits, its open edits and its new files, but not the later commits of the base", (t) => {
	const root = mkdtempSync(path.join(tmpdir(), "select-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const git = (...args) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
			{ cwd: root, stdio: ["ignore", "pipe", "ignore"] },
		);
	const write = (name) =>
		writeFileSync(path.join(root, name), `${Math.random()}`);
	git("init", "-q", "-b", "main");
	mkdirSync(path.join(root, "deep"));
	for (const name of ["old", "edited", "moved"]) write(name);
	git("add", ".");
	git("commit", "-qm", "one");
	write("old");
	git("commit", "-qam", "two");
	git("switch", "-qc", "work", "HEAD~1");
	git("mv", "moved", "deep/été");
	git("commit", "-qam", "three");
	write("edited");
	write("new");
	assert.deepEqual(changedSince("main", root), [
		"deep/été",
		"edited",
		"moved",
		"new",
	]);
});
