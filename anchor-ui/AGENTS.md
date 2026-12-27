# Agent Guide: anchor-ui

Admin dashboard for the Anchor OaaS platform (Vite + React + TanStack Router/Query).

## Generated client — `src/client/` (do not edit)

Regenerate after **any** OpenAPI change, before writing frontend code (`pnpm openapi-ts`, or `./generate_anchor.sh`; see [testing](../docs/development/testing.md)).

CI fails if `src/client/` differs from the commit.

- Validate forms with the generated Zod schemas — never hand-write validation for a field that exists in the spec. The generated schemas mark every field optional (OpenAPI default), so layer `.superRefine()` on top for required-field rules and UX messages.
- API fields are snake_case, form state is camelCase — map when surfacing field errors.

## Searches and pagination

Tables page by `offset` for their page numbers, and pass the `sort_by` and `sort_direction` they show. A list that loads more, an infinite query, or a loop that reads every page uses `pagination.cursor` and `next_cursor` instead, and ends on the first page without a `next_cursor`, never on `count` or `total`. A collection of a persisted resource has a `POST .../search`: do not add a `GET` list. See [cursor-paginated searches](../docs/technical/cursor-pagination.md).

## Forms & state

- Local form state: `useState` + generated Zod schema. Server state: TanStack Query.
- Write-only fields (passwords, secrets) are never pre-populated from a server response.
- An effect that copies every query answer into form state erases what the person typed when a reload lands. Never write one. A form that stays open after a save uses `useFormEdits` (`src/hooks/useFormEdits.ts`), which keeps only the edits over the saved values. A TanStack Form resets on a new answer only while `form.state.isDirty` is false; after an edit, only its unedited fields take the new values.
- After a save, put the answer in the cache with `storeSaved` (`src/lib/store-saved.ts`), so no form opens on the value from before it.
- A page opens at once with the copy the browser kept from the last visit, up to 5 minutes old. A form that saves by itself holds its save until a read made since then has answered, and asks when that answer differs from what the person edits (`EmailTemplateBuilder`).
- A page that takes its record's ID from the URL stays mounted when only the ID changes, for example on Back. Give its form `key={id}`, or an edit moves to the other record.

## Testing

A browser-visible change ships with a flow file: read `../docs/development/browser-tests.md`. Writing, extending, diagnosing, tuning or showing Playwright tests: read `e2e/guide/README.md` first. Reviewing browser changes or asynchronously populated forms: read `e2e/guide/review.md`.

Before implementing a browser-visible feature or behavior change, read `../.claude/skills/anchor-feature-review/SKILL.md`. It loads the repo-owned review procedure and Anchor bindings for responsive tests, screenshot inspection, independent validation and readable PR videos.

anchor-ui is an **app**: Storybook component tests for reusable UI + Playwright e2e per feature (same pattern as `echopoint/apps/frontend/e2e/`). Run the mutating e2e suite against a local backend, never prod.

Query by role/accessible name — no CSS/XPath selectors, no snapshot churn.

Creating or changing a component: add a worst-case story beside the feature story, using `break-ui` when installed. Keep worst-case stories beside the feature story, fix broken or visibly poor outcomes in the same PR, and record remaining fragile cases.

## Verification

Run `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test-storybook` before you push; CI runs the same five as separate steps.

Capture before/after images with `pnpm ui-shot` (Storybook port 6007); attach via `gh pr create/edit --attach`. `.ui-craft/` is ignored local scratch and never committed.

## Code style

- Avoid comments — name variables and functions clearly instead. Comment only a genuinely complex algorithm.

## UI work

Follow [the UI system and design-system consumer rule](docs/ui-system.md), shared with Echopoint. Anchor is built on Field (`@nanostackorg/design-system` 1.x). Import UI only from `@nanostackorg/design-system`, never a subpath; no local copies and no `className` or `style` on Field components (`pnpm lint:field` enforces Field's ESLint plugin). Pages and routes compose closed components with props; typed product visuals use plain elements, Tailwind and Field tokens. Search the design system before adding UI. A neutral missing part goes back to the design system.

Read a component's API for the installed version in `node_modules/@nanostackorg/design-system/dist/llms/components/<slug>.md`, and current design-system source from [nanostack-design-system on GitHub](https://github.com/nanostack-dev/nanostack-design-system) or an optional local clone's `origin/main`. Inspect the version pinned in `package.json` when reconciling an API difference. No sibling clone is required; [dependency ownership](../docs/technical/dependencies.md) explains the standalone path.


Surface rules, semantic tokens, feedback states, the theme setting (light, dark, higher contrast) and the Product/Platform shell live in `docs/ui-system.md`. Never author `dark:` classes: Field tokens switch with the theme. A new page goes in `src/lib/navigation.ts` ([ADR-0027](../docs/adr/0027-admin-ui-scopes-pages-by-product-like-echopoint-workspaces.md)).

For editable resource lists, open a dedicated detail page for View and Edit. Use one resource detail component for both modes; row clicks and Edit actions open edit mode, while View actions open read-only mode. Keep other row controls independent.
