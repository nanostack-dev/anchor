# Anchor browser coverage inventory

The managed app suite covers the keys in `src/routes/routePaths.ts`, plus the
organization-license child pages registered separately. It drives the real local
Anchor browser and API in desktop Chromium. This is a behavior inventory, not a claim of 100% code,
branch, device, browser or API coverage.

<!-- e2e-coverage:start -->
Generated from `playwright.app.config.ts` discovery. Refresh with
`pnpm update:e2e:coverage`; CI checks this block with `pnpm check:e2e:coverage`.

The managed app suite declares **91 scenarios in 17 spec files**.

| Spec | Scenarios |
| --- | ---: |
| [access/access-explainer.e2e.ts](../features/access/access-explainer.e2e.ts) | 3 |
| [access/permissions.e2e.ts](../features/access/permissions.e2e.ts) | 5 |
| [access/resource-types.e2e.ts](../features/access/resource-types.e2e.ts) | 3 |
| [access/roles.e2e.ts](../features/access/roles.e2e.ts) | 7 |
| [access/scoped-roles.e2e.ts](../features/access/scoped-roles.e2e.ts) | 5 |
| [access/tenancy.e2e.ts](../features/access/tenancy.e2e.ts) | 7 |
| [auth/bootstrap.e2e.ts](../features/auth/bootstrap.e2e.ts) | 1 |
| [auth/session.e2e.ts](../features/auth/session.e2e.ts) | 11 |
| [integrations/email.e2e.ts](../features/integrations/email.e2e.ts) | 6 |
| [integrations/integrations.e2e.ts](../features/integrations/integrations.e2e.ts) | 7 |
| [licensing/migrations.e2e.ts](../features/licensing/migrations.e2e.ts) | 3 |
| [licensing/organizations.e2e.ts](../features/licensing/organizations.e2e.ts) | 9 |
| [licensing/schema.e2e.ts](../features/licensing/schema.e2e.ts) | 4 |
| [licensing/templates.e2e.ts](../features/licensing/templates.e2e.ts) | 4 |
| [platform/administration.e2e.ts](../features/platform/administration.e2e.ts) | 3 |
| [platform/api-keys.e2e.ts](../features/platform/api-keys.e2e.ts) | 4 |
| [platform/products.e2e.ts](../features/platform/products.e2e.ts) | 9 |
<!-- e2e-coverage:end -->

Count refresh and checks use Playwright's full JSON discovery inventory without
starting Docker, the app or a browser. The generated block counts declared
scenarios; it does not establish that they passed. Maintain the behavior and
boundary descriptions below when changing a scenario. Historical run counts and
timings stay in [performance](performance.md).

The tables describe assertions present in the scenarios. A route annotation
detects inventory drift; it does not prove that its controls were exercised or
that a run passed. Before reporting verified coverage, run `pnpm test:e2e:verify`
and inspect `test-results/app/results.json` for every scenario. A stale-runtime
failure, failed assertion, skipped scenario or bootstrap reused against an
initialized database does not establish fresh-install coverage. See
[performance](performance.md) for run evidence and [troubleshooting](troubleshooting.md)
for reproduced defects and repairs.

Each ordinary scenario owns a disposable product. Worker platform admins share
only their authenticated login; browser contexts and product data are isolated.
API calls prepare unrelated data and check persistence. They do not count as a
browser action. The tenant write helper creates a local product management key;
it never uses saved development credentials.

## Session, platform and product administration

Specs: [bootstrap](../features/auth/bootstrap.e2e.ts),
[session](../features/auth/session.e2e.ts),
[administration](../features/platform/administration.e2e.ts),
[products](../features/platform/products.e2e.ts).

| Route key and path | Browser actions asserted | Preparation or boundary | Spec |
| --- | --- | --- | --- |
| `INIT` — `/init` | First owner/tenant signup, launch, authenticated app and initialized health. | Requires the fresh disposable database; warm runs log in instead. | bootstrap |
| `LOGIN` — `/login` | Guest route/search preservation, required/email validation, real rejected credentials, internal redirect, reload, cookie refresh, logout, external redirect containment and a server address that a link cannot choose. A signed-in person who opens `/login`, `/register` or `/init` lands on the Dashboard or the return address, without the guest page on the way; a failed platform check offers a retry and goes on by itself when an offline browser is online again; a session that the server ended leads back to `/login`. An address that no route takes asks a guest to log in, then says "Page not found" with a link to the Dashboard. | API registers an isolated invited admin for the session journey. The held or failed platform check and the ended session are injected responses. | session |
| `REGISTER` — `/register` | Invitation email locked, mismatched passwords rejected, signup, automatic login and reload persistence. | Invitation is created through the platform UI; guest context follows its copied link. | administration |
| `INDEX` — `/` | Selected-product summary and Products navigation. A number or a list that failed to load says so and loads again on request. | API product, selected through real header controls. Other dashboard links are not individually clicked. | products, session |
| `PLATFORM_USERS` — `/platform/users` | Search, email sort, pagination, owner delete disabled, single and selected bulk admin deletion. | API invitations/registration create disposable admins. No user create/edit UI is claimed. | administration |
| `PLATFORM_INVITATIONS` — `/platform/users/invitations` | Email validation, create, copy signup link, search, email sort, pagination and single/bulk deletion. | Twelve API invitations prepare list behavior; browser-created invitation drives signup. | administration |
| `PRODUCTS` — `/products` | Create validation/cancel/reset, search, Name facet/clear recovery, name sorting, pagination, selection/reload and single/bulk deletion that leaves outsiders. The switcher and the account menu close when their link opens a page. | API products prepare the list; the lifecycle creates its product through the UI. | products |
| `PRODUCT_EDIT` — `/products/$productId/edit` | Name/description, Config tab, organization-key prefix, protection, reload and unprotect before deletion. A product that does not exist and a product that failed to load have different messages, each with a way on. A new name reaches the product switcher without a reload, and a refused key prefix names the allowed characters. Back to another product drops an unsaved edit instead of showing it there. | API checks persisted state; protected delete control must remain disabled. | products |
| `SETTINGS_USER` — `/settings/user` | Heading and “Settings are coming soon”. | Implemented placeholder; no settings save controls exist. | products |
| `SETTINGS_APP` — `/settings/app` | Heading and “Settings are coming soon”. | Implemented placeholder; no settings save controls exist. | products |

## Management keys, permissions and roles

Specs: [management keys](../features/platform/api-keys.e2e.ts),
[permissions](../features/access/permissions.e2e.ts),
[roles](../features/access/roles.e2e.ts),
[scoped roles](../features/access/scoped-roles.e2e.ts),
[access explainer](../features/access/access-explainer.e2e.ts),
[tenancy](../features/access/tenancy.e2e.ts).

| Route key and path | Browser actions asserted | Preparation or boundary | Spec |
| --- | --- | --- | --- |
| `PRODUCT_API_KEYS` — `/products/product-api-keys` | Search, Name/Status facets and clear recovery, name sort, pagination, edit navigation, single/bulk deletion, persisted empty list and absence of clear key after reload. | Immutable keys are API prerequisites; mutable key is created through the UI. | management keys |
| `PRODUCT_API_KEY_NEW` — `/products/product-api-keys/new` | Required name, mutable switch, permission search/select-all-visible/Selected filter, review/back, create, reveal and copy clear key once. | Built-in management permissions come from the real catalog. | management keys |
| `PRODUCT_API_KEY_EDIT` — `/products/product-api-keys/$apiKeyId/edit` | Mutable name/grant update, immutable metadata update with grants locked, missing-key recovery. | API persistence assertions and an API-deleted missing fixture. | management keys |
| `PRODUCT_USERS` — `/products/users` | Email search, Status facet, pagination, empty recovery and no create, edit or delete buttons. Suspend from the row menu: required reason, the only-member organization preselected and a shared one left out, Suspended badge with the reason, reload, then reactivate. Clerk ingestion also appears here. | Product users, organizations and memberships are API fixtures or signed Clerk ingestion; API reads check the persisted user and organization status. Partial failure of the organization calls is story-only. | tenancy, integrations |
| `PRODUCT_PERMISSIONS` — `/products/permissions` | Built-in catalog search, Name facet, pagination, clear empty search and no create/delete controls. | Software-managed Anchor permission catalog, distinct from resource permissions. | permissions |
| `PRODUCT_RESOURCES_PERMISSIONS` — `/products/resources/permissions` | Create link, Name facet, sort, pagination, search/empty recovery, single/bulk delete and affected-role warning; Resource type column, the roles holding each permission (one roles search per page) and the `resource_type` filter opened from the canvas. | API permissions prepare list/bulk data; a role holds a grant for deletion impact; API scoped roles fill the Roles column. | permissions, scoped roles |
| `PRODUCT_RESOURCE_PERMISSION_NEW` — `/products/resources/new-permission` | Resource type chosen first with no preset, `{slug}:` name prefill, create and the detail it opens; opened from an empty scope, the type and prefix are preset. | Outside `/permissions/` because a permission may be named `new`. | permissions, scoped roles |
| `PRODUCT_RESOURCE_PERMISSION_DETAIL` — `/products/resources/permissions/$permissionName` | View, immutable name, description edit/cancel/save/reload and missing-resource recovery. | API checks persisted description and committed deletion. | permissions, roles |
| `PRODUCT_RESOURCE_TYPES` — `/products/resources/types` | Read-only tree with the locked Organization, self-nesting badge and per-type role/permission counts; edit mode with `+` handle and keyboard naming (Enter keeps, Escape drops, `N` adds, arrows move, Enter renames), parent and nesting changes, delete confirmation, disabled delete with reasons, discard, publish and reload; the custom roles switch of Organization and of a product's own type published with the draft; a refused publish keeps the draft and names the blocking role; Check access (DR-F5) stays disabled until an Organization, a member, a permission and a resource are chosen by search, answers Allowed with the granting roles, an Organization's custom role included, and the resource chain, or Denied with the plain-language reason, and lights the chain's types and the granting type on the canvas. | API publishes the starting tree and scoped permissions and roles; API checks the published tree. The explainer's API registers the resources, the member and the folder role assignment, and for the custom-role case turns on the project switch, creates the custom role and assigns it on the project; the 503 and error states are story-only. | resource types, access explainer |
| `PRODUCT_ROLES` — `/products/resources/roles` | Create link, Name facet, sorting, pagination, search, single/bulk delete, assigned-role error and mixed bulk outcomes; Resource type column, permission count, Resource type facet in the URL, and the filter opened from the canvas. Copy ID says whether the browser copied it. | API permissions/membership prepare grants and an assigned role. Failed deletion retains its row. | roles, scoped roles |
| `PRODUCT_ROLE_NEW` — `/products/resources/roles/new` | One page: Scope (Create role disabled until a type is chosen), Details, Permissions grouped by type from the scope down with types above left out, group Select all, Summary, create; an empty scope explains itself and links to a pre-scoped permission; a role with no permission. | API publishes the tree and scoped permissions. | roles, scoped roles |
| `PRODUCT_ROLE_DETAIL` — `/products/resources/roles/$roleId` | View with scope and key, edit/cancel with the scope fixed and the same filtered permissions, renamed role and grant replacement, reload and missing-role recovery. | API checks persisted name/grants/scope; permission deletion must leave `permissions: []`. | roles, permissions, scoped roles |

## Organization views

Spec: [tenancy](../features/access/tenancy.e2e.ts). These are admin views of
tenant data. API creation or membership assignment is prerequisite setup, not
coverage of a browser create/assign flow.

| Route key and path | Browser actions asserted | Preparation or boundary | Spec |
| --- | --- | --- | --- |
| `ORGANIZATIONS` — `/organizations` | Search, Name facet, name sort, pagination and no selection, create, edit or delete controls. Suspend from the row menu with a reason, Suspended badge with the reason, then reactivate. | Twelve API organizations for the overview; API reads check the persisted status. A failed reactivation is story-only. | tenancy |
| `ORGANIZATIONS_APIS_KEYS` — `/organizations/api-keys` | Organization picker, scoped search/Status facet, obfuscated key and grants, no clear key or mutation controls, empty recovery. | Two organizations and API-created organization keys; read-only list. | tenancy |
| `ORGANIZATION_MEMBERSHIPS` — `/organization-memberships` | Organization picker, twelve-member pagination, email/name search, role display and empty recovery. Invitations tab: Status facet, cancel, single/bulk delete and organization isolation. | API users, roles, memberships and invitations; invitation create/accept are not browser controls here. | tenancy |

## Licensing

Specs: [schema](../features/licensing/schema.e2e.ts),
[templates](../features/licensing/templates.e2e.ts),
[organization licenses](../features/licensing/organizations.e2e.ts),
[migrations](../features/licensing/migrations.e2e.ts).

| Route key and path | Browser actions asserted | Preparation or boundary | Spec |
| --- | --- | --- | --- |
| `PRODUCT_LICENSE_SCHEMA` — `/products/licensing/schema` | Missing-schema guidance; visual/text create/edit/cancel; String, Number, Boolean, Enum and both Limit usage shapes; rules, conversion, remove field, diagnostics and required/duplicate/range/shape validation. | Schema scenarios create through the UI; other license scenarios declare via API. | schema |
| `PRODUCT_LICENSE_TEMPLATES` — `/products/licensing/templates` | Missing-schema guidance, create/detail links, server search by name and description (mixed case, `%` matched literally), server total, Status facet, name sort, pagination/page size and archived read-only rows. | API tiers prepare list/archive cases. No archive/delete UI is claimed. | schema, templates |
| `PRODUCT_LICENSE_TEMPLATE_NEW` — `/products/licensing/templates/new` | Required name/all schema values, out-of-range rejection and create with every field type. | API schema prerequisite. | templates |
| `PRODUCT_LICENSE_TEMPLATE_DETAIL` — `/products/licensing/templates/$templateId` | View/edit/cancel/save/reload, archived direct edit denied, missing-template recovery and followed value propagation preserving customer adjustments. | API organizations/adjustments prepare propagation; archival itself is API setup. | templates |
| `ORGANIZATION_LICENSE` — `/organizations/license` | Search, Tier facet, matched/custom/unlicensed states, tier names and facet options for a template beyond the first hundred, Next/Previous pagination, selected/current-page/all-query selection, migration preview, preserve/discard adjustments and changed/unchanged/failed results. | API organizations, tiers and adjustments; deleting one reviewed customer via API triggers partial failure. | schema, organizations, migrations |
| `ORGANIZATION_LICENSE_DETAIL` — `/organizations/license/$organizationId` | Limits fullest first with every usage state; usage history opened by control and by `?field=` link, empty history, 24h/7d/30d/90d requests; edits by number, switch, choice, text, handle drag and arrow keys; client and server refusals; discard, one minimal save, Undo and Reset to the tier with persistence; leave guard Stay/Discard; changes list for tier moves, first grant, followed update, sets and resets, past fifty records by `next_cursor`, with a failed older page; `/usage` and `/values` redirects; a license without limits; unlicensed, missing and withdrawn-tier states; a tier beyond the first hundred templates. | Usage is reported through the real API. API adjustments prepare the long history, propagation and migration cases. | organizations, templates, migrations, scoped roles |
| `ORGANIZATION_ROLES` — `/organizations/license/$organizationId/roles` | The organization's roles, read-only, marked Managed or Custom, with scope, permission count and Resource type facet; no create, edit, delete or selection controls. | API turns on Organization's `allows_custom_roles` and creates a custom role: those are the product's settings calls, not admin UI. | scoped roles |

## Provider integrations and events

Spec: [integrations](../features/integrations/integrations.e2e.ts).

| Route key and path | Browser actions asserted | Preparation or boundary | Spec |
| --- | --- | --- | --- |
| `PLATFORM_INTEGRATIONS` — `/platform/integrations` | Legacy redirect to selected product integrations. | Selected API product; no separate global provider configuration. | integrations |
| `INTEGRATION_CLERK` — `/platform/integration-clerk` | Legacy redirect to selected product Clerk setup. | Selected API product. | integrations |
| `PRODUCT_INTEGRATIONS` — `/platform/$productId/integrations` | Redirect destination renders SMTP provider overview. | Provider actions are exercised on their dedicated routes; card navigation is not individually asserted. | integrations |
| `PRODUCT_INTEGRATION_CLERK` — `/platform/$productId/integration-clerk` | Create/configure webhook secret, reset draft, pause/reload/resume, ingested user/activity visible, Load older activity beyond the first fifty audit entries (a failed older page keeps the loaded entries and retries) and instance delete. A list that failed to load offers a retry in place of the set-up controls. | API posts invalid and correctly signed Clerk webhooks; real local ingestion is asserted. API configuration updates generate the long audit log. Live vendor API reconciliation is excluded. | integrations |
| `PRODUCT_INTEGRATION_SMTP` — `/platform/$productId/integration-smtp` | Required host, local SMTP create/connect, metadata update/reload, blank password preservation, pause/resume and delete cancel/confirm. A list that failed to load offers a retry in place of the set-up controls. | Owned Mailpit SMTP; local PLAIN/NONE configuration. External delivery/TLS vendors are excluded. | integrations |
| `PRODUCT_EVENTS` — `/products/events` | Categories/filter/no-results, checkbox selection, endpoint save/discard/reload, signing secret shown once and endpoint clear. | API creates an organization; the real queue delivers a signed webhook to an owned loopback receiver, whose body/signature are verified. | integrations |

## Email

Spec: [email](../features/integrations/email.e2e.ts).

| Route key and path | Browser actions asserted | Preparation or boundary | Spec |
| --- | --- | --- | --- |
| `EMAIL_TEMPLATES` — `/products/email/templates` | Empty list, Create template navigation, page size/Next/Previous pagination, single deletion after Cancel and a second confirmation, bulk deletion leaving the unselected template. | API templates prepare pagination/deletion cases; builder lifecycle begins with UI creation. | email |
| `EMAIL_TEMPLATE_BUILDER` — `/products/email/templates/$templateId` | Name/subject/Monaco HTML autosave and Copy HTML; inferred STRING variable/required flag; NUMBER/BOOL/OBJECT/LIST schema editing, nested object/list fields and field/variable removal; form/raw examples, list rows, remove/save/reload; delayed initial Examples response blocks creation/save until saved values load, then preserves saved and new examples together; a template or draft read answering 500 opens no editor, saves nothing and can be read again, while a deleted template is not found; rendered iframe/subject, manual Refresh preview; publish/reload; Send test. All editor assets must stay on app origin. | API configures SMTP, prepares the independent typed-variable template and checks persisted drafts/examples. Mailpit receives the real addressed/rendered message; rendered preview verifies number/boolean/nested-value coercion. | email |
| `EMAIL_SENDS` — `/products/email/sends` | Recipient/subject/SENT record, Sent/Failed status filters sent to the search, Failed no-results, Clear all recovery and page size/Next/Previous pagination with the server total. | UI test-send creates a real record; API sends prepare the smallest eleven-record pagination boundary through real local SMTP. Mailpit independently confirms delivery in the send journey. Read-only delivery history. | email |

## Remaining behavior boundaries

The suite covers the route families and primary lifecycles above. Ancillary
dashboard/provider-card links still lack individual click assertions. Do not
count their route annotation as proof that these particular controls passed.

The ordinary complete gate uses desktop Chromium. The separate
`playwright.review.config.ts` validates selected changed-feature scenarios on
mobile, tablet and desktop with screenshots/video; each PR records its exact
selection and results. This is device emulation, and does not imply all existing
scenarios have passed on every device or that Firefox/WebKit or real hardware
were tested. Numeric and boolean email examples, nested object fields and a list
of objects are covered, but arbitrary recursive nesting and every schema/rule
combination are not enumerated in browser scenarios. The suite observes genuine
validation failures, rejected credentials, missing records and partial migration
failure; it does not systematically inject HTTP timeouts, dropped connections,
server failures or retry permutations. Keep deterministic parser and contract
combinatorics in the separate fast suites.

External Clerk API reconciliation needs a vendor test tenant and scoped API key.
It is separate from the signed local ingestion tested here. External SMTP
provider transport/deliverability likewise needs its own controlled environment;
the ordinary suite verifies real local SMTP and Mailpit delivery. Placeholder
settings pages and read-only tenant lists do not have
missing browser CRUD coverage: those actions are absent from the implemented UI.

When adding a route or action, update the relevant row and scenario together,
name the API prerequisites, and run that domain before the full suite. Add the
new failure recipe to the owning troubleshooting file. Preserve the separate
unit, Storybook and backend contract suites; this inventory does not replace
them.
