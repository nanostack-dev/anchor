# Anchor Agent Guide

Work in an isolated worktree from `origin/main`.

## Commands

- Go: `apps/anchor`; UI: `anchor-ui`; SDK: `clients/go`. Before committing Go: `./scripts/lint.sh backend --changed`, then full `./scripts/lint.sh backend`.
- Focused CT: `cd apps/anchor && go test ./cmd/it/ct/... -run '<TestName>' -count=1`.
- Contract: edit `apps/anchor/cmd/http/openapi.yaml`, run `./generate_anchor.sh` in `apps/anchor`, then `make generate-client`. Generated files change only through generators.
- Other checks: [testing](docs/development/testing.md).

## Rules no check catches

- A changed status, code, field or precondition on a route updates the anchor and echopoint gate flows before merge ([postmortem](https://github.com/nanostack-dev/infra/blob/main/docs/postmortems/2026-11-25-gate-flows-behind-the-change.md)).
- A uniqueness pre-check races: map the constraint with `OnUnique` and add a concurrent-write case ([postmortem](docs/postmortems/2026-10-16-api-key-name-race-500.md)).
- A duplicate that counts as success maps the unique violation, then re-reads and returns the committed row.
- A write that derives state from a row reads that row under a row lock in the same transaction.
- A self-rescheduling job removes duplicate pending copies; a per-resource job holds a pglock on that resource ([ADR-0020](docs/adr/0020-self-rescheduling-jobs-collapse-duplicates.md)).
- TxObserver locks follow observer type-name order, so replicas cannot deadlock ([postmortem](docs/postmortems/2026-10-31-tx-observer-order-deadlock.md)).
- A write to a catalogued resource calls `events.Emit` inside the same `InTx`, covered by a `CaptureEvents` CT.
- Status follows addressing: path 404, body or query 400, another tenant's resource 404; a broken invariant the caller could not cause is a bare wrapped error (500).
- An include is one batch read per resource through the owning subsystem, never derived data.
- A search validates its whole input before any shortcut, and its order ends on the primary key.
- Before replacing a list or consumer, pin the old behaviour with a parity matrix of tests.
- Migrations expand then contract: never drop or rename a column the running version reads.
- Each CT builds its own fixtures with unique values and scopes every read; never mutate the shared tenant.
- A delivery the address guard refuses, or a call the Product's provider plan does not include (402), completes its job with a warning: it is the Product's configuration, not a failed job.
- A component other Runners use closes in `Stop`, after every Runner returned; its `Run` only starts it and waits, because the App cancels all Runners at once ([postmortem](docs/postmortems/2026-12-26-openfga-closed-before-http-drain.md)).
- An SMTP integration is re-verified hourly; a dead credential logs smtp integration verification failed ([postmortem](docs/postmortems/2026-12-15-prod-ses-smtp-credentials-rejected.md)).
- A fix covers every failure of its class, not just the one seen.
- On a CI failure, reproduce with the CI command; never weaken assertions, skip or retry to get green.
- A merged PR is not deployed: confirm the deployed commit includes it ([postmortem](https://github.com/nanostack-dev/ci-workflows/blob/main/docs/postmortems/2026-11-25-per-push-diff-stranded-backend.md)).

## Rare procedures

Browser work: [anchor-ui/AGENTS.md](anchor-ui/AGENTS.md), [feature-review skill](.claude/skills/anchor-feature-review/SKILL.md). [Troubleshooting](docs/development/troubleshooting.md), [deployment](docs/runbooks/deployment.md), [rollback](docs/runbooks/rollback.md), [docs index](docs/README.md). Follow the [PR template](.github/pull_request_template.md).
