# Integrations, events and email

Run this domain with the same managed local runtime as the other domains:

```sh
E2E_REUSE_SERVER=1 pnpm exec playwright test --config playwright.app.config.ts \
  --project chromium --no-deps e2e/features/integrations \
  --reporter=list --output=test-results/integrations
```

Use `E2E_REUSE_SERVER=1` only when this worktree's managed frontend is already
running. Otherwise use the regular app-suite command, which starts it.

## Local integration fixtures

SMTP setup starts asynchronous connection verification. An enabled integration
can still be `CONFIGURING`; the visible `Live` badge represents the enabled
switch, not a successful SMTP handshake. `configureSMTP` polls the real API for
`ACTIVE` before a send prerequisite is considered ready. The runtime's Mailpit
accepts SMTP AUTH PLAIN over plaintext, matching the backend CT configuration.

Keep Clerk's optional API key empty. Saving an API key immediately starts real
Clerk reconciliation against the vendor API. The local browser test covers the
actual configuration UI and signed incoming webhooks with a generated webhook
secret. It verifies user creation and audit activity. Hosted reconciliation and
vendor account provisioning need separate integration credentials and are not
claimed by these local tests.

Legacy integration routes must wait for product selection and then redirect to
the product route. Rendering the product component from the legacy route caused
a strict route-parameter lookup to fail before selection settled. The initial
redirect repair exposed a second defect: the installed TanStack `Navigate`
component uses a layout effect and compares the complete props object by
identity. New inline JSX props during navigation repeatedly updated the router,
raising React's maximum-depth error even though the final URL assertion passed.
Keep the separate legacy-route scenario and the shared uncaught-error assertion.
Use a navigation effect keyed by loading state and product ID; memoizing only
the nested `params` object does not stabilize the complete `Navigate` props.

For secret-preservation checks, save a generated local secret once, then submit
an unrelated update with the secret field blank. Verify the behavior using that
same secret afterward; an obfuscated marker alone does not prove preservation.

## Mailpit isolation

Mailpit's inbox is shared across workers. Never clear the inbox, assert its
global total, or inspect the latest message without a recipient filter. Each
test generates a unique recipient and polls for the matching message. Product
deletion cleans Anchor's records; Mailpit messages belong to the disposable
runtime and disappear at teardown.

## Draft persistence and event delivery

Email draft edits debounce before persistence. Wait for the real draft API to
contain the intended body and variable schema before publishing or reloading.
Do not add a fixed sleep to make the race disappear. Examples save separately
from the draft; wait for their own endpoint before checking a reload.

Monaco's native EditContext textbox is covered by its rendered text. Click the
accessible `HTML editor` region to focus it, then send keyboard commands to its
textbox. With the suite's Windows `Desktop Chrome` user agent, use `Control+A`,
`Backspace`, then `keyboard.insertText`. Clicking the textbox directly is
intercepted; merely focusing it and inserting over a selection left old content
in the real draft. Polling the draft body proved that clearing first replaced
the whole document. Keep the keyboard path instead of evaluating Monaco's model
or forcing a click through the overlay.

The builder uses `LocalEditor`, which loads Monaco and only its HTML/editor
workers from lazy local chunks. The React wrapper's default loader downloads
editor assets from a CDN. Configure the local Monaco API before mounting that
wrapper, as shown by the [Monaco React Vite integration](https://github.com/suren-atoyan/monaco-react#use-monaco-editor-as-an-npm-package)
and [Monaco ESM integration](https://github.com/microsoft/monaco-editor/blob/main/docs/integrate-esm.md).
The browser scenario records requests and requires every editor asset to come
from the loopback app; package setup must not reintroduce external asset loads.
Keep `monaco-editor` an exact direct dependency and use `.js` in exported ESM
subpaths for its strict package exports. `LocalEditor.stories.tsx` retains empty,
single-line and realistic long invoice HTML fixtures for component verification.

The realistic doctype and attribute fixture exposed stock light-theme text below
the required contrast ratio. Even Monaco's built-in high-contrast light theme
left the doctype gray at 3.94:1. `LocalEditor` inherits the usual light theme and
sets only those HTML tokens to the application's semantic `--foreground` color,
converted to the hex format Monaco requires. Keep the accessibility checks and
the real doctype/attributes in the story; disabling checks or removing markup
would hide the defect. The same fixture covers a 320px container and doubled
editor text size.

Publishing originally kept the `Draft only` badge visible after the mutation
completed. The generated TanStack keys contain an object with `_id`, so string
keys such as `["getEmailTemplate"]` do not invalidate them. Mutations must use
the generated query-key factories; keep the immediate `Published` assertion
before reload so a stale cache cannot pass as persistence coverage.

Clerk signs the exact incoming bytes, including whitespace and property order.
The original handler reconstructed the decoded JSON before validating it;
correctly signed unsorted JSON then failed with
`INTEGRATION_WEBHOOK_VALIDATION_FAILED`. Go fixtures used sorted `json.Marshal`
output, hiding that mismatch. Preserve the wire body before generated decoding,
and keep the browser scenario's original `JSON.stringify` order in its signed
request. Do not sort test JSON to accommodate the defect.

Raw-body capture is bounded to 1 MiB before decoding; an oversized webhook
follows the existing `400` invalid-body response. Middleware unit tests require
unchanged wire bytes, untouched non-webhook requests and rejection before the
handler on overflow. Keep that bound when changing the capture path.

The event test owns a loopback HTTP receiver, selects only `organization.created`
in the visible catalog, saves the endpoint in the UI, and creates an organization
through the supported API to trigger delivery. It checks the received envelope
and Standard Webhooks signature using the one-time secret returned by the UI
save request. Always close the receiver in `finally`.

The signing-secret notification can cover **Discard** after the endpoint save.
The failed browser action log showed the visible toast title and content intercepting
the button's pointer events. The accessibility snapshot names this notification
as the dialog **Store the event signing secret now. It is not shown again.**, with
a **Dismiss** button, matching the shared design-system toast source. After
checking the newly minted secret panel, scope to that named dialog, hover it,
activate **Dismiss** with `press("Enter")`, and assert the dialog is absent before
editing and discarding the endpoint draft. This follows the real dismissal
control without a fixed delay or forced click. The action log does not establish why
the notification remained visible; do not infer a product defect from this
pointer interception alone. Base UI marks **Dismiss** `aria-hidden` until
the toast stack expands on hover or focus, so the role locator cannot find it
before the hover. Before design system 0.2.6 the stack was already expanded at
this point, most likely because the 500 ms slide-in passed under the cursor; with
the shorter entrance it is not.
Keep the reload, one-time secret and signed-delivery
assertions after dismissal.

After this repair, the signed-webhook scenario passed three consecutive Chromium
runs with one worker in 25.7 seconds, then all eight integration scenarios passed
with two workers in 17.0 seconds on 2026-10-05. Both checks reused the owned local
preview under Node 24 and used zero retries. These focused checks validate the
recipe; use the full-suite comparison for overall performance claims.

Send history is a read-only delivered feature: its status filters are tested.
Single and bulk deletion apply to the email template list, which exposes those
actions. Do not describe API-seeded sends as coverage of an absent send-creation
page or add nonexistent history deletion actions.

## Email controls and regressions

The builder journey checks the actual clipboard after **Copy HTML**, waits for a
real POST triggered by **Refresh preview**, and then checks publishing, reload,
test sending and delivered Mailpit output. Clipboard permissions belong to this
test's browser context and must not be granted globally.

The typed-form journey changes the schemas through the visible NUMBER, BOOL,
OBJECT and LIST controls, edits object properties and list item properties, and
removes a property, a variable, a list row and the saved example. It verifies the
real draft and example endpoints before reload. Repeated nested form inputs have
the same accessible labels; positional locators are limited to these displayed
repeated inputs. Examples display detected range variables before other
variables, while the Variables panel keeps schema order. Do not assume those
two orders are identical.

Keep the numeric formatting and false conditional in the preview assertion.
Sending the form strings `"12.5"` and `"false"` directly to Go templates rendered
`%!f(string=12)` and took the true branch. Schema-aware payload conversion must
produce a number and Boolean, while OBJECT and LIST inputs must produce JSON
objects and arrays. Also keep `printf "%.2f" .count` in the template: scanning
quoted text as a variable incorrectly added `2f` to the Examples form. Variable
detection must skip quoted template literals.

The pagination journey creates eleven templates and eleven real SMTP sends,
then selects **Show 10** and visits both pages with **Next** and **Previous**.
Eleven is sufficient to test the endpoint boundary without a large fixture.
List responses must report the total matching rows, not `len(items)` from the
current page; otherwise the table disables Next. The send-history filter must
map both status and template ID from API query parameters into the scoped
repository query. The browser's Failed facet must hide the successful delivery
and Clear all must restore it. Keep this UI assertion even when API filter tests
also exist.

Before the loading regression was added, the eight scenarios in this folder passed together in the Chromium app run on
2026-10-05 with two workers and zero retries. That verifies the local integration
configuration, signed Clerk ingestion and event delivery, SMTP email journey,
typed forms, removals, filters and pagination described above. Hosted vendor
reconciliation remains outside these fixtures. A domain pass is not a pass for
the entire app; use the current whole-suite report before making that claim.

### Initial Examples hydration

The first full run after the earlier fixes merged passed 55 of 56 scenarios.
The typed-form journey clicked **New example**, then timed out waiting for
**Example name**. Its snapshot still showed the Examples tab selected, the
clicked New example button active, and **No examples yet**. The examples GET
starts when that panel mounts. Its editor initially held `[]`, exposed both
write actions, and then replaced local state with the late first response.
A fast creation was lost; saving before that response could replace existing
server examples with the editor's initial empty list.

Keep **New example** and **Save examples** disabled until the initial server
examples, active selection and rendered hydration state have been set together.
Query completion alone does not mean local hydration has completed. Pending
data shows **Loading examples…**, not the empty state. A failed initial GET
shows **Could not load examples.** and **Retry**, with writes still blocked;
Retry must load the saved examples before enabling editing. Marking the editor
initialized when the user creates a new example would discard any saved sets
in the delayed response.

The browser regression **email examples wait for saved data before creation or
saving** in `e2e/features/integrations/email.e2e.ts` fetches the real local GET,
holds its response behind a controlled promise, asserts the loading/write
boundary, then releases the unchanged response. It adds a new set through the
UI and verifies that the real examples endpoint retains both saved and new
sets. Do not replace the response with invented data, wait for the GET in the
ordinary scenario to hide the defect, or add a fixed delay.

Hold only the first GET. Saving invalidates the examples query, so the editor
reads the endpoint again while the test polls the API and ends. A route that held
every GET was still running `route.fetch` or `route.fulfill` for that refetch when
the context closed. Between 2026-11-10 and 11-18 it failed four CI runs with
`route.fulfill: Fetch response has been disposed` or `route.fetch: Target page,
context or browser has been closed`, each with every assertion passed. Later GETs
now continue unchanged, and `finally` calls
`page.unrouteAll({ behavior: "ignoreErrors" })` so no handler outlives the test.

`src/components/email/EmailTemplateBuilder.stories.tsx` independently holds the
initial response in **Delayed Examples Preserve Saved And New**. Its first
assertion failed before the repair because New example was enabled. **Failed
Examples Retry Without Replacing Saved Data** failed before the error repair
because its visible failure state was absent. **Examples Loading** keeps the
response pending for matched visual captures; **Empty**, **One** and **Worst
Case** cover empty data, a saved set, and realistic long, short and CJK names.
The form retains full selected names and values even when sidebar text is
truncated.

Rendering a loaded example also exposed the STRING type badge's 3.02:1 contrast
ratio. The badge uses the full semantic muted-foreground token; applying `/70`
opacity to it failed the required 4.5:1 ratio. Keep Storybook accessibility
checks enabled rather than omitting the loaded example state.

With the managed runtime already running, reproduce the focused browser checks:

```sh
E2E_REUSE_SERVER=1 pnpm exec playwright test --config playwright.app.config.ts \
  --project chromium e2e/features/integrations/email.e2e.ts \
  --grep 'email examples wait|email variable schemas' --workers=1 --retries=0
pnpm exec vitest --config vitest.workspace.ts run \
  src/components/email/EmailTemplateBuilder.stories.tsx
```

On 2026-10-05, the held-response browser regression and the original typed-form
journey passed with bootstrap (3 checks, 38.8 seconds). All seven builder stories
passed, including accessibility checks (8.88 seconds). Matched pending-state
images used `pnpm ui-shot`, the same fixture, a 1200×800 viewport and light mode.
Local evidence remains in `.ui-craft/merged-complete.log`,
`.ui-craft/examples-regression-red.log`,
`.ui-craft/examples-regression-green.log`, `.ui-craft/examples-story-red.log`,
`.ui-craft/examples-error-story-red.log` and `.ui-craft/examples-story-all.log`.
These focused results do not replace the next complete-suite verification.

The Examples contract has no explicit limits on names, variable-object size or
the number of sets. This remains a **Fragile** boundary for very large input;
the realistic fixtures verify retained data without claiming an unbounded-list
performance guarantee or adding unrelated limits.


The complete affected-first verification then passed all 57 app scenarios, including the new held-response regression, with zero skips, retries or flakes. Its report gate verified every scenario exactly once. Evidence: `.ui-craft/examples-full-verify.log` and the current `test-results/app/results.json`.

### An edit erased by a late reload

In the responsive review the Clerk journey found **Reset** disabled right after
it turned **Enabled** off. The page copied the integration into form state from
an effect that ran on every new answer. The list is read again after a save, and
500 ms between two actions is enough for that answer to land after the edit and
put the saved value back. **Clerk edits made right after a save survive a slow
reload** holds that second read, edits the switch, then releases it. Keep the
controlled response: at full speed the journey often passes with the defect.

### An edit shown on another product

A product switch opens the same page with another ID. **Back** then changes only
the ID, so React keeps the General form mounted, with the edit of the product
just left. Saving would have renamed the wrong product. The form is keyed on the
product ID. **an unsaved edit stays with its product when the person goes back
to another one** covers General and the Clerk secret. Use the browser history in
such a test: `page.goto` reloads the app and hides the fault.

### Email builder below 1280 px

The builder used to put the preview beside the editor from 768 px. On a tablet
the sidebar left 232 px for each column: names were 0 px wide and **Remove
variable** sat under the preview. The preview is now a **Preview** tab below
1280 px, so assertions on the preview call `showPreview` first. Playwright
reported the missing width as `element is not visible` on an input it had
resolved; look at the screenshot before you change the locator.

The tablet review ran Chromium under an iPad user agent. Monaco then added a
second textbox, took Command instead of Control as its shortcut key, and started
a clipboard write on every click and key press. Chromium refused each write, and
the page reported an uncaught `Canceled`. Safari itself was not tested. The
tablet profile is now an Android tablet, which matches the browser that runs.
