# Anchor documentation

Start with [AGENTS.md](../AGENTS.md) for task-specific pointers and [CONTEXT.md](../CONTEXT.md) for canonical domain vocabulary. This index and all required procedures are usable from a standalone clone; the Nanostack workspace only helps locate repositories and optional skills.

| Need | Owner |
| --- | --- |
| Current system and dependency boundaries | [Architecture](technical/architecture.md), [dependency ownership](technical/dependencies.md) |
| Consequential decisions and rationale | [Designs](design/), [existing ADR history](adr/) |
| Local prerequisites/runtime and native agent discovery | [Setup](development/setup.md) |
| Test selection, generators and CI | [Testing](development/testing.md), [browser tests of a pull request](development/browser-tests.md), [CI speed and layout](development/ci.md), [deployed flow suites](development/flow-suite-testing.md) |
| Rules no check catches | [AGENTS.md](../AGENTS.md) |
| Verified developer repairs | [Troubleshooting](development/troubleshooting.md) |
| Release and recovery | [Deployment](runbooks/deployment.md), [rollback](runbooks/rollback.md) |
| Logo, icon, favicon and lockup | [Anchor logo](brand/README.md) |
| Frontend/component/browser detail | [anchor-ui/AGENTS.md](../anchor-ui/AGENTS.md), [anchor-ui documentation](../anchor-ui/docs/) and [browser test guide](../anchor-ui/e2e/guide/README.md) |
| Issues, triage and vocabulary maintenance | [Issue tracker](agents/issue-tracker.md), [triage labels](agents/triage-labels.md), [domain docs](agents/domain.md) |

## Capability and reference documents

Existing authoritative paths remain valid; new current-behavior documents belong in `technical/`. Some older specs contain proposals as well as shipped behavior, so check their status and owning source before asserting that a feature exists.

- [api key permission cache](api-key-permission-cache.md)
- [Access evaluation](technical/access-evaluation.md): the AuthZEN-shaped call a product makes to decide one request, its reasons and freshness
- [Platform user authentication](technical/authentication.md): registration session handoff, tenant lookup by `user_id` and the multi-tenant login fail-closed rule
- [Cursor-paginated searches](technical/cursor-pagination.md): the cursor contract, every search with its order, keys and index, the deprecated lists and the tests
- [Integration webhook events](technical/integration-webhook-events.md): how a stored webhook event is processed, why a settled event stays settled, the shutdown hand-back and the stranded-event sweep
- [Clerk reconcile scheduler](technical/clerk-reconcile-scheduler.md): one self-rescheduling chain, duplicate collapse, per-instance lock, event ordering, tombstones and 404-confirmed reconcile deletion ([ADR-0026](adr/0026-clerk-sync-event-ordering-and-tombstones.md))
- [Admin UI shell and scope](../anchor-ui/docs/ui-system.md#shell-and-scope): Field's shell with Product pages first and Platform pages under their own heading, the Product switcher and link tabs ([ADR-0027](adr/0027-admin-ui-scopes-pages-by-product-like-echopoint-workspaces.md))
- [SMTP integration verification lifecycle](technical/smtp-verification.md): status transitions, re-verification on config/enable updates, `webhook_secret` refusal, the stale-run guard, send retries and the hourly re-verification
- [Distributed tracing](technical/tracing.md): OpenTelemetry wiring, OTEL_* configuration, span naming and which outbound calls forward trace context
- [Product-role permission updates](technical/role-permission-updates.md): omission, empty replacement and generated SDK semantics
- [Resource types](technical/resource-types.md): a product's tree of resource types, the scope of every role and permission, the scope rollout and the admin canvas
- [Managed and custom roles](technical/managed-and-custom-roles.md): roles the Product manages, an Organization's own roles, who may hold each, and their rollout
- [Authorization engine](technical/authorization-engine.md): OpenFGA running inside Anchor, each Product's store, and the steps that move decisions onto it; [ADR-0025](adr/0025-one-openfga-model-per-release-version.md), one model per `(product_id, model_version)` across rolling deploys; [sync flow](technical/authorization-sync-flow.html), a step-by-step view of the tables one membership write changes; [authorization sync](technical/authorization-fgasync.md), the sync engine and how to add a source; [replay middleware](technical/authorization-replay-middleware.html), how a write reaches OpenFGA before its response
- [Resources](technical/resources.md): the registry of a product's own resources, their parent rules, locks, internal events and parent tuples
- [product events spec](product-events-spec.md)
- [Product event delivery](technical/product-event-delivery.md): the delivery worker, its retry schedule, the endpoint breaker, the 410 rule and its known limitations; [ADR-0024](adr/0024-event-delivery-retries-for-a-day-and-retires-endpoints-slowly.md), why it retries for a day and retires endpoints slowly

Postmortems: [2026-10-07 duplicate Clerk reconcile](postmortems/2026-10-07-duplicate-clerk-reconcile.md), [2026-10-16 concurrent API key creates answered 500](postmortems/2026-10-16-api-key-name-race-500.md), [2026-10-26 product user create required a name the contract marks optional](postmortems/2026-10-26-product-user-name-contract-drift.md), [2026-10-31 concurrent catalog writes deadlocked across replicas](postmortems/2026-10-31-tx-observer-order-deadlock.md), [2026-11-04 product user status outside the contract enum](postmortems/2026-11-04-product-user-status-enum.md), [2026-11-09 e2e-app startup budget](postmortems/2026-11-09-e2e-app-startup-budget.md), [2026-11-17 transient SMTP AUTH reply answered 500](postmortems/2026-11-17-smtp-auth-transient-not-retried.md), [2026-11-19 failure audit row lost in the aborted transaction](postmortems/2026-11-19-failure-audit-in-aborted-tx.md), [2026-12-02 relay TCP resets failed dev sends and one message went out twice](postmortems/2026-12-02-smtp-resets-failed-sends.md), [2026-12-15 AWS closed the prod account at free-plan end, so SES rejected the SMTP credential (535)](postmortems/2026-12-15-prod-ses-smtp-credentials-rejected.md), [2026-12-26 OpenFGA closed before the HTTP server had drained](postmortems/2026-12-26-openfga-closed-before-http-drain.md). Each has its `.json` source and the standalone `.html` report beside it.

[Research](research/) contains sourced unresolved proposals; read each document's status before treating it as implementation.

## Maintain alongside implementation

Update the owning page in the same PR when behavior, setup, validation, a reusable fix or domain language changes. Keep component documentation beside its owner and link it here. Preserve ADR numbering/history; separate current technical behavior from rationale, proposals and incidents. Verify links and commands against final source and retain no credentials or sensitive raw logs.

- [Domain glossary](../GLOSSARY.md)
