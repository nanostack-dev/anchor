# Add a browser test to a pull request

A change that a person sees in the admin UI ships with a browser test: a flow file in [`e2e/browser`](../../e2e/browser). On the pull request, [`browser-tests.yml`](../../.github/workflows/browser-tests.yml) runs the tests that the change touches, with `echopoint flow run -f`, on the machine of the job, against the app of the branch. No account, secret or token is needed. The check is not required.

The Playwright suite ([its guide](../../anchor-ui/e2e/guide/README.md)) stays as it is.

## Run the tests of your change

From the root of the repository, with Docker running:

```sh
pnpm install --frozen-lockfile   # once in a worktree
node e2e/browser/run.mjs --changed origin/main
```

This chooses the tests, starts the app of your checkout as Playwright does, on a free port, runs the tests and stops everything. When no test covers the change, it says so and starts nothing. Open edits and new files count.

| Command | |
| --- | --- |
| `node e2e/browser/run.mjs e2e/browser/roles.flow.yaml` | These tests only |
| `node e2e/browser/run.mjs --all` | Every test |
| `... --parallel 2` | Two at once, as on a pull request. The default is four |
| `... --video` | Also a video of each browser step. It shows everything that the page shows, secrets too |
| `... --keep` | The app stays up after the tests. The output says how to stop it |
| `node e2e/browser/select.mjs --changed origin/main` | Only the choice, as JSON |

After a red run, `e2e/browser/results/<test>/` has a picture of the page at the failed step and `result.json`. The logs of the app and the API are beside it. On a pull request the same files are the artifact `browser-tests-<attempt>`, for 7 days, without a video.

What it needs, besides the [local setup](setup.md):

- **Chromium.** When there is none, the error gives the command that installs it.
- **The CLI.** The first run downloads the public release that `e2e/browser/cli-checksums.txt` names, and checks it. `ECHOPOINT_CLI=<path>` takes another binary. For another version, replace that file with the `checksums.txt` of the release, and set the version of saltimbanque in `browser-tests.yml` to the one in the `go.mod` of that CLI.

## Write a test

Copy [`phone.flow.yaml`](../../e2e/browser/phone.flow.yaml), the shortest one. The steps of a browser step are those of [saltimbanque](https://github.com/nanostack-dev/saltimbanque/blob/main/docs/steps.md).

1. The first lines say what the test covers:

   ```yaml
   # covers: anchor-ui/src/components/product/roles/**, apps/anchor/internal/domain/product/role/**
   # main: true
   ```

   They are comments because a flow file refuses an unknown key. `**` is any path, `*` stays in one folder, `{a,b}` is a choice, a comma ends a path, and `# covers:` can repeat. `# main: true` puts the test in the short set that also runs when shared code changes. Keep that set small.
2. Start with the function `logged-in-administrator`. It gives a new administrator and a new product, and logs in once. The whole test must end within one hour, the life of the token. End with `delete-administrator` and `run_when: always`. It deletes everything whose name or address holds `{{$runId}}`, so put that in each product, administrator and invitation that you make. The name of a product starts with `0-ui-`.
3. Make data with the API and do the task in the browser. Each browser step is a new browser. It starts with the session, so it opens its page at once, with the new product selected:

   ```yaml
   browser:
     base_url: "{{admin.appUrl}}"
     session: "{{admin.session}}"
     fail_on_page_errors: true
     steps:
       - goto: /products/resources/roles
   ```

   - **Another product.** `product-with-key` makes one with a product key. Open it first: `goto: "/platform/{{second.id}}/integrations"`, then an `expect` of the button `Switch product, current: Platform, {{second.name}}`.
   - **Steps at the same time.** Steps with the same session can run at the same time when they share no data. What a step changes in its own browser, such as the theme, does not reach the others.
   - **A short time limit.** `{{$isoTimestamp}}` is the start of the run, and the log-in can wait a minute or more for a free browser. So a test with a limit such as `+30s` starts with `make-administrator`, makes its data, and then calls `administrator-session`, as [`people.flow.yaml`](../../e2e/browser/people.flow.yaml) does.
   - **Log in yourself.** In a step that has the session, never log out and never answer `/v1/me` with a made-up 401: the app then ends or renews what all steps share. A test of the log-in, the log-out or the end of a session starts with `make-administrator` and fills in the form in each browser step, as [`sign-in.flow.yaml`](../../e2e/browser/sign-in.flow.yaml) does.
   - **Keep the steps in the test.** A browser step inside a function, a loop or a poll keeps no pictures and no list of steps.
4. Put an `expect` after each action that changes something. Wait for what the page says, never for a time. The limit of an `expect` is 5 s. Give the notice after a write `timeout_ms: 15000`, because a busy machine can hold a write for longer. A table searches 300 ms after the last key. When it already shows the total that you expect, first search for something that matches nothing, or the late rows close the menu that you opened.
5. To hold a key, write `ControlOrMeta`, not `Control`: a Mac takes Control and a click as a right click.
6. For the buttons of the browser write `go: back` and `go: forward`. They wait until the address is the one before or after, not for what the app draws. So put an `expect: page` with the `url` behind them.
7. Write `fail_on_page_errors: true` in each browser step. The step then fails when a script of the page fails and nothing catches it, also when the page still looks right. An error that comes up is a fault of the app: repair it. When it is expected, allow this one error and give the reason in a comment:

   ```yaml
   fail_on_page_errors:
     allow:
       # The test takes the network away, and the map of the vendor does not catch that.
       - "Error: no connection to the map"
   ```

   A step that must accept every error says `fail_on_page_errors: false # <reason>`. An error counts for the step that runs when it comes, so end the steps with an `expect`.
8. Break the feature on purpose, see the test fail at the right step, and put the feature back. A test that cannot fail is worse than none.

A test calls a function by its `id:` or by its path below `e2e/browser`. A new function needs an `id:` too: any new UUID. `node e2e/browser/select.mjs --check` finds a test without `# covers:`, a path that matches no file, a function that is missing and a browser step without `fail_on_page_errors`. Codes in comments, such as `AUTH-04`, number the behaviors that the tests check.

### Values

The same files also run against the dev environment, so `run.mjs` gives a test the names that exist there:

| Name | Here |
| --- | --- |
| `anchorAppUrl` | The address of the app |
| `nanostackBaseUrl` | The address of the API: here the same, because the app of the checkout passes `/v1` on |
| `email`, `password` (secret) | The first administrator |
| `nanostackProductId`, `anchorSharedProductId` | Two products that are Protected. `make-administrator`, which `logged-in-administrator` calls, stops when one is not |
| `mailpitUrl`, `mailHost`, `mailPort` | The local mail server: its web address, and where it takes mails. Only here |

A text with double braces of its own, such as a mail template, would be read as a reference. Put it in `<test>.values.json` beside the test, as [`mail-templates.values.json`](../../e2e/browser/mail-templates.values.json) does. On dev the same names are variables of the flow.

Private addresses are refused, as in a deployment. Playwright runs the same app with private addresses allowed.

A test that reads `{{mailpitUrl}}` sends mails to the local mail server, which has a private address. `run.mjs` runs such tests last: it starts the API again, and then mail servers with a private address are allowed. Dev has no such mail server, so say in the description that the test is not stored in Echopoint. [`mail-delivery.flow.yaml`](../../e2e/browser/mail-delivery.flow.yaml) is one.

### What does not run on a branch

The CLI refuses steps that need a stored run, and names them: `webhook_wait`, `email_wait`, integration, `postgres`, `redis` and `bash` steps. So the test of event deliveries runs only on dev: it waits for a webhook at a public address. [`events-settings.flow.yaml`](../../e2e/browser/events-settings.flow.yaml) covers the settings of the Events page here, and Playwright a delivery.

## Which tests run

1. A test that changed, or its values.
2. Each test that uses a changed function, also through another function.
3. Each test whose `# covers:` matches a changed path. The Go tests, unit tests and stories choose nothing.
4. When shared code changed (the generated client, the layout, sign-in, the contract, a migration, the scripts of these tests or what they start; the list is `SHARED` in `select.mjs`), also the tests with `# main: true`.

The label `browser-tests-all` runs every test. The page of the job shows the choice with its reasons, and the changed product files that no test covers.

## After the merge

The file in the repository is the source. A maintainer stores it in Echopoint, where it runs against dev, and adds the `id:` of the stored flow to the file. A new function is stored before the tests that call it. End the description of a test with `Source: anchor/e2e/browser/<file>. Change it there.` A change of a file that has an `id:` is stored again after its merge. The description has room for 1000 characters.
