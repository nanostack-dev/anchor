# Testing and generation

Run affected-area local E2E before pushing behavior changes; current-head CI is the complete final gate. Browser fixtures, coverage and responsive review remain owned by [anchor-ui/e2e/guide](../../anchor-ui/e2e/guide/README.md) and the [local review adapter](../../.claude/skills/anchor-feature-review/SKILL.md).

| Check | Working directory and command |
| --- | --- |
| Focused component test (Docker/testcontainers) | `apps/anchor`: `go test ./cmd/it/ct/... -run '<TestName>' -count=1` |
| New/changed CT parallelism | `apps/anchor`: `go test ./cmd/it/ct/... -count=1 -shuffle=on`, then `go test ./cmd/it/ct/... -count=1 -race -parallel 32` |
| Service/package selection | `apps/anchor`: `go test ./cmd/it/service/... -count=1` or the affected `./internal/<package>/...` |
| Backend lint | Repository root: `./scripts/lint.sh backend` |
| Backend build | `apps/anchor`: `go build ./...` |
| UI gates | `anchor-ui`: `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test-storybook` |
| Affected ordinary browser journey | `anchor-ui`: `pnpm test:e2e:app <spec>`; inspect `test:e2e:affected`/selection guidance before using its planner |
| Complete app verification | `anchor-ui`: `pnpm test:e2e:verify --base <actual-PR-base-ref>` |
| Browser tests of a change ([how to run and add one](browser-tests.md)) | Repository root: `node e2e/browser/run.mjs --changed origin/main` |
| Responsive browser review | `anchor-ui`: `pnpm test:e2e:review <spec>`; bootstrap + mobile/tablet/desktop, per local adapter |

UI `build` does not check types. `scripts/check-migrations.py`, the `ctrules` test (`apps/anchor/cmd/it/ctrules`) and the forbidigo rules in `.golangci.yml` enforce migration, CT isolation and error-constructor rules.

A CT takes its expected status from `openapi.yaml`, not from the handler: every create operation has one case that sends only the contract's required properties and expects 2xx ([postmortem](../postmortems/2026-10-26-product-user-name-contract-drift.md)).

Fixture platform users carry a password hash at bcrypt's lowest cost, because hashing at the production cost was half the suite's CPU. A test about the hash or the time of a login calls `dslfactory.SetProductionPasswordHash` first.

## Go lint

The repository lint script owns backend lint: it runs in `apps/anchor` with the repository-root `.golangci.yml`, even when invoked by absolute path from another directory. Local commands and backend CI run the same build of the version pinned in [`apps/anchor/tools/golangci-lint/go.mod`](../../apps/anchor/tools/golangci-lint/go.mod), with a 15 m timeout. Details are in [setup](setup.md#go-linter).

| Stage | Command from the repository root |
| --- | --- |
| Iteration: formatting of changed Go files | `./scripts/lint.sh backend --format-changed` |
| Iteration: all configured checks on changed Go packages | `./scripts/lint.sh backend --changed` |
| Before submission: full backend lint | `./scripts/lint.sh backend` |

Run full backend lint before committing/pushing Go or lint-tooling changes or reporting work ready. CI retains full analysis over `./...`. Iteration is partial: package lint includes its test files and required dependency analysis, but defers checks of importing packages to the full gate. Package lint already includes the configured formatters; a separate formatting pass is optional for faster feedback.

The Go verification workflow runs for pull requests against any base branch, including stacked parent branches, so every layer receives `ci-ok` on its own head. Change detection still selects backend/frontend jobs. Preview flag/upsert, preview toggle and preview teardown remain limited to a `main` PR base; main push deployment conditions are unchanged.

## Regenerate contracts and database models

1. Change `apps/anchor/cmd/http/openapi.yaml` before generated server/client code. Schema changes are migrations, never hot database edits.
2. From `apps/anchor`, run `./generate_anchor.sh` (Go and pnpm required). It generates the server, the go-jet models, the repository bases, the config and wiring files and the frontend client. The script no longer starts its own database: `nanostack gen db` uses Docker, or the server that `NANO_GEN_DATABASE_URL` names, only when the migrations or the framework version changed since `internal/db/gen/anchor/nanogen.sum`.
3. From the repository root, run `make generate-client` for the separate `clients/go` SDK. Verify intended generated diffs and relevant builds/tests.
4. Update the route-security golden only for an intentional policy change: from `apps/anchor`, `UPDATE_ROUTE_SECURITY=1 go test ./internal/security/ -run TestContractSecurityIsUnchanged`, then review `internal/security/testdata`.

## Deployed API suite and CI

Status/error contract changes also update the Echopoint flow assertions of the `anchor` suite. It lives only in the prod echopoint organization and targets the dev APIs through its `dev` environment; the dev organization does not copy it. Follow the [flow-suite procedure](flow-suite-testing.md); inspect and edit the flows through the Echopoint MCP (`search_flows` by tag `anchor`, `export_flow`), not the CLI. The post-deploy gate runs the same selection.

[Go Build and Test](../../.github/workflows/go.yml) runs every check and reports `ci-ok`; [CI speed and layout](ci.md) explains its parts. Preserve the PR preview marker and report executed, skipped, blocked and unknown checks.

The [PR body lint](../../.github/workflows/pr-body-lint.yml) fails a pull request whose description uses a closing keyword (`fix`, `close`, `resolve`) on an issue or pull request reference: merging would close that item, even in another repository. Cite other items with "see"; editing the description re-runs the check.
