# Agent Guide: anchor-ui

Admin dashboard for the Anchor OaaS platform (Vite + React + TanStack Router/Query).

## Generated client — `src/client/` (do not edit)

`@hey-api/openapi-ts` generates `types.gen.ts`, `zod.gen.ts` (schemas prefixed `z`), and `@tanstack/react-query.gen` from `../apps/anchor/cmd/http/openapi.yaml`. Config: `openapi-ts.config.ts`.

Regenerate after **any** OpenAPI change, before writing frontend code:

```sh
(cd apps/anchor && ./generate_anchor.sh) # from the repository root; includes UI client, no database of its own
(cd anchor-ui && pnpm openapi-ts)        # frontend-only regeneration from the same contract
```

CI regenerates the client and fails if the result differs from the commit. Do not
leave `src/client/` stale.

- Validate forms with the generated Zod schemas — never hand-write validation for a field that exists in the spec. The generated schemas mark every field optional (OpenAPI default), so layer `.superRefine()` on top for required-field rules and UX messages.
- API fields are snake_case, form state is camelCase — map when surfacing field errors.

## Searches and pagination

Tables page by `offset` for their page numbers, and pass the `sort_by` and `sort_direction` they show. A list that loads more, an infinite query, or a loop that reads every page uses `pagination.cursor` and `next_cursor` instead, and ends on the first page without a `next_cursor`, never on `count` or `total`. A collection of a persisted resource has a `POST .../search`: do not add a `GET` list. See [cursor-paginated searches](../docs/technical/cursor-pagination.md).

## Forms & state

- Local form state: `useState` + generated Zod schema. Server state: TanStack Query.
- Write-only fields (passwords, secrets) are never pre-populated from a server response; guard with `useRef` so query invalidation does not reset the form.

## Testing

Writing, extending, diagnosing, tuning or showing browser tests: read `e2e/guide/README.md` first. Reviewing browser changes or asynchronously populated forms: read `e2e/guide/review.md`.

Before implementing a browser-visible feature or behavior change, read `../.claude/skills/anchor-feature-review/SKILL.md`. It loads the repo-owned review procedure and Anchor bindings for responsive tests, screenshot inspection, independent validation and readable PR videos.

anchor-ui is an **app**: Storybook component tests for reusable UI + Playwright e2e per feature (same pattern as `echopoint/apps/frontend/e2e/`). Run the mutating e2e suite against a local backend, never prod.

Query by role/accessible name — no CSS/XPath selectors, no snapshot churn.

Creating or changing a component: follow the worst-case story and review checks in the local [delivery workflow](../docs/development/agent-workflow.md). Installed `break-ui` can assist; skill availability does not change the requirement. Keep worst-case stories beside the feature story, fix broken or visibly poor outcomes in the same PR, and record remaining fragile cases.

## Verification

Run these before you push. CI runs the same four as separate steps.

```sh
pnpm check        # biome and shared UI contract
pnpm typecheck    # tsc, both projects
pnpm test         # vitest
pnpm build        # vite only, no type check
pnpm test-storybook # styled Chromium component/feature tests
```

While iterating, `pnpm lint:changed` and `pnpm format:changed` run Biome on only the `.ts`/`.tsx`/`.mjs` files changed since `origin/main`; `pnpm check` still covers the whole app.

`pnpm build` does not check types. `pnpm typecheck` is a different command. Run
both. `pnpm typecheck:app` skips `.storybook` and `vitest.workspace.ts`; the
deploy pipeline runs that one as a precondition, before anything ships.

Capture before/after images with `pnpm ui-shot` (Storybook port 6007); attach via `gh pr create/edit --attach`. `.ui-craft/` is ignored local scratch and never committed.

## Code style

- Avoid comments — name variables and functions clearly instead. Comment only a genuinely complex algorithm.

## UI work

Follow [the UI system and design-system consumer rule](docs/ui-system.md), shared with Echopoint. Anchor is built on Field (`@nanostackorg/design-system` 1.x). Import UI only from `@nanostackorg/design-system`, never a subpath; no local copies and no `className` or `style` on Field components (`pnpm lint:field` enforces Field's ESLint plugin). Pages and routes compose closed components with props; typed product visuals use plain elements, Tailwind and Field tokens. Search the design system before adding UI. A neutral missing part goes back to the design system.

Read a component's API for the installed version in `node_modules/@nanostackorg/design-system/dist/llms/components/<slug>.md`, and current design-system source from [nanostack-design-system on GitHub](https://github.com/nanostack-dev/nanostack-design-system) or an optional local clone's `origin/main`. Inspect the version pinned in `package.json` when reconciling an API difference. No sibling clone is required; [dependency ownership](../docs/technical/dependencies.md) explains the standalone path.


Surface rules, semantic tokens, feedback states, the theme setting (light, dark, higher contrast) and the Product/Platform shell live in `docs/ui-system.md`. Never author `dark:` classes: Field tokens switch with the theme. A new page goes in `src/lib/navigation.ts` ([ADR-0027](../docs/adr/0027-admin-ui-scopes-pages-by-product-like-echopoint-workspaces.md)).

For editable resource lists, open a dedicated detail page for View and Edit. Use one resource detail component for both modes; row clicks and Edit actions open edit mode, while View actions open read-only mode. Keep other row controls independent.
