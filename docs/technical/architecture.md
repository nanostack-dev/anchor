# Anchor architecture

Anchor owns the Product → Organization → resource hierarchy, identity directory, RBAC, organization credentials and licensing vocabulary defined in [CONTEXT.md](../../CONTEXT.md). Consumer products authenticate their own users and gate their own licensed actions; Anchor validates and records their state.

## Components and data flow

```text
Platform administrator / Product backend / Anchor UI
    -> OpenAPI HTTP handlers + auth/tenant middleware
    -> domain validation and services, wired by Uber FX
    -> transactor + go-jet repositories -> TimescaleDB/PostgreSQL
    -> durable product-event queue -> signed Product endpoint delivery
```

- [apps/anchor/cmd/app/app.go](../../apps/anchor/cmd/app/app.go) composes the service. [OpenAPI](../../apps/anchor/cmd/http/openapi.yaml) generates the strict HTTP interface; [internal/api](../../apps/anchor/internal/api/) implements it.
- Existing hierarchy services/repositories live in `apps/anchor/internal/service` and `internal/repository`. New subsystems own FX package trees such as [license](../../apps/anchor/internal/license/), [events](../../apps/anchor/internal/events/), email and integrations; [ADR-0007](../adr/0007-first-feature-slice-in-anchor.md) records that boundary.
- [Migrations](../../apps/anchor/migrations/) own schema changes. Generated go-jet models, transaction boundaries and service validation follow the rules in [AGENTS.md](../../AGENTS.md). TimescaleDB aggregates usage history under [ADR-0005](../adr/0005-timescaledb-for-usage-history.md).
- Redis backs authentication/cache behavior. Product API key scope changes evict caches through supported management endpoints; see [permission cache](../api-key-permission-cache.md).
- Product writes and their event enqueue share a transaction. [Event worker](../../apps/anchor/internal/events/worker.go) makes signed Standard Webhooks deliveries from durable queue state; [product event delivery](product-event-delivery.md) has its retry schedule, 410 rule and address checks. Inbound identity-provider callbacks remain integration webhooks; [ADR-0017](../adr/0017-product-events-use-standard-webhooks.md) records the protocol. A self-rescheduling queue job also reconciles every Clerk instance on an interval; see [Clerk reconcile scheduler](clerk-reconcile-scheduler.md). One replica per hour re-verifies every enabled `ACTIVE` SMTP integration through a pgkit `pgcron` schedule and logs a refused credential at error; see [SMTP integration verification](smtp-verification.md#scheduled-re-verification). Each replica deletes finished queue jobs on a schedule: done jobs after 7 days and failed jobs after 30 days, measured from their last update ([integration_queue.go](../../apps/anchor/internal/service/integration_queue.go), pgkit `RunRetention`). Failed-job history older than that lives only in logs.
- [anchor-ui](../../anchor-ui/) is the React administration app, built on Field (the Nanostack design system) with Echopoint's shell: Product pages first, Platform pages under their own heading ([ADR-0027](../adr/0027-admin-ui-scopes-pages-by-product-like-echopoint-workspaces.md)). [clients/go](../../clients/go/) is a separate Go module generated from the same contract and replaced locally by the service/test module.

[Dependencies and source ownership](dependencies.md) describes shared libraries and external CI/deployment. The [documentation index](../README.md) links current capability guides and preserved specs; a proposal in a spec is not proof that it shipped.

## Integration ingestion decision

An integration instance derives `CanIngest` and its diagnostic `IngestionBlockReason` from one private decision. Disabled state takes precedence over missing or blank webhook secrets, followed by lifecycle status. Active is the only allowed state; unknown statuses remain blocked. Error diagnostics are arbitrary stored text, so even the text `active` cannot authorize ingestion. Exported methods and reason strings stay stable.

## Licensing row locks

Licensing uses the existing framework transactor context for locked repository reads: call `FindByOrganization(transactor.ForUpdate(txCtx), ...)` inside the existing transaction. The retained repository lookup keeps its tenant/product/organization predicate and one-row limit. Keep the decorator inline on the read; subsequent writes use the undecorated transaction context.

Template synchronization and adjustment retain their product advisory lock before the row read; migration inherits its outer session lock. These arrangements are distinct and must not be combined during a readability refactor.

## Service operation phases

`CreateWithMember` resolves its existing organization/membership result through a private idempotency helper before acquiring the existing creation lock, and again under it, because a competing create can commit between the two. Metadata validation still precedes that lookup; absent entities after a membership lookup remain server-invariant errors.

Product API-key updates prepare a requested permission replacement separately from the transaction/refetch and post-commit cache eviction. Omitted permissions skip preparation; an explicit empty replacement still checks mutability and clears permissions.

Email sends check rate limits through a private helper after rendering/variable encoding and before selecting or creating the durable send row. Dedupe and failed-row reuse run on the request context. Once the send row exists, the provider dispatch (bounded to 60 s) and the terminal-status write (5 s) run on contexts detached from the request, so a caller that hangs up cannot cancel delivery or the provider's transient-reply retry; a duplicate request meanwhile gets the in-flight row. A retry of a `FAILED` send moves its row back to `QUEUED` before it dispatches, in one conditional update, so of two concurrent retries one dispatches and the other gets the in-flight row. The SMTP provider counts a send as delivered once the relay answers 250 to the end of DATA: a failed QUIT after that (a relay that resets the connection instead of answering 221) is only logged, because marking the row failed would let the caller's retry resend a delivered message under the same Message-ID. Outbound SMTP targets are validated at config validation and again at dial time through `internal/netguard` (blocking loopback, link-local/metadata, RFC1918, CGNAT, and non-public IPv6 addresses unless `core.integration.allow_private_hosts` is explicitly enabled in local/test config, default `false`), and failed send records persist only sanitized error categories into `email_send_records.last_error` while full transport/peer errors stay in server logs. Template rendering (`internal/email/renderer`) enforces a shared 10,000-step runtime budget across subject, HTML and text (counting every `range` iteration and every template invocation via AST instrumentation), caps each rendered part at 256 KiB, and honours context cancellation on every step.

Inbound webhook ingestion is idempotent on the provider's event ID (`UNIQUE (integration_instance_id, external_event_id)`). A sequential duplicate finds the stored event and returns it. Two concurrent deliveries can both miss that check: the loser's insert trips the constraint, `CreateInternal` maps it to `ErrIntegrationEventExists`, and after the aborted transaction the service re-reads the committed event and returns the same `200` with the winner's event ID. It never answers a duplicate with a `409`.

Email template draft and publish calls read the template `FOR NO KEY UPDATE` and run in one transaction, because each derives the next draft and published pointers from the current ones. Publish archives the old version, publishes the draft and opens the next draft in that transaction, so concurrent publishes run one after the other and each publishes the draft current at that moment. `NO KEY UPDATE` rather than `UPDATE` keeps send-record inserts, whose foreign key takes `KEY SHARE` on the template, from waiting behind the lock. A `DRAFT` row the template does not point at, which the earlier unlocked publish could leave behind, is re-pointed by the next draft read, draft update or publish.
