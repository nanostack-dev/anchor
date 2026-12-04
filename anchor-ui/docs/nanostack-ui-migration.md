# Nanostack design-system adoption

Anchor's UI moved twice. The first adoption ([Anchor #174](https://github.com/nanostack-dev/anchor/issues/174)) replaced local shadcn copies with `@nanostackorg/design-system` 0.2–0.3 and the glass material. The second, recorded here, moves it to **Field**, the design system's 1.0 rebuild (`1.0.0-beta.1`), the same way Echopoint's frontend moved first (echopoint PRs #1072, #1074 and #1078). The rules that result live in [ui-system.md](ui-system.md); the design system's own guide is `docs/migration/1.0.md` in its repository.

## What changed

| Area | 0.3 | Field |
| --- | --- | --- |
| Imports | `components/*`, `blocks/*`, `layout/*`, `provider` subpaths | One entry point, `@nanostackorg/design-system`; ESLint `nanostack/no-deep-imports` |
| Styling | Tailwind `@source` into the package, shadcn tokens, glass material, Plus Jakarta Sans and Outfit | Compiled `styles.css` and `fonts.css` (Instrument Sans, Geist Mono), Field's Tailwind theme (`tailwind.css`) behind `layers.css`, `--ns-*` tokens |
| Theme | Light only | Light, dark and higher contrast, stored by `ThemeSettingProvider`, top-bar `ThemeMenu`, `d` shortcut, pre-paint script |
| Shell | `AppShell` block with six sidebar groups, submenus, greyed-out Product pages, "Working on:" dropdown | Field `AppShell`, Echopoint's scope switcher (`Platform / <Product>`), Product then Platform navigation, link tabs for former submenus ([ADR-0027](../../docs/adr/0027-admin-ui-scopes-pages-by-product-like-echopoint-workspaces.md)) |
| Components | Parts (`CardHeader`, `DialogContent`, `DropdownMenuItem`, `FieldLabel`) | Props (`<Card title>`, `<Dialog title footer onSubmit>`, `<Menu trigger>`, `<Field label error>`) |
| Feedback | Global `toast.add`, `Toaster` | `useToast().show`, mounted by the provider |
| Icons | lucide-react and Phosphor | Phosphor only |

## Kept on purpose

- `AnchorDataTable` keeps TanStack Table v8 for server paging, sorting, filtering, column visibility, page and all-matching selection and bulk retry. It renders Field's `Table` parts, as Echopoint's TanStack adapter does; Field's `DataTable` has no server paging or all-matching selection.
- The selected Product stays in `localStorage`, not the URL, so routes, e2e specs and the coverage matrix keep their paths.
- Monaco (email editor), Recharts (usage charts) and @xyflow/react (resource-type canvas) stay; their surroundings use Field parts and their colours come from Field tokens.

## Regression ledger

- Authentication, register and init; the sidebar collapse and phone drawer; Product switch from list and detail pages; account menu and log out; query, hash and external links.
- Table filter, search, sort, visibility and page size; checkbox and selection menu; all-matching callbacks; loading, empty, load-error, stale and retry states.
- Page-only bulk selection, sequential mutations, partial failure and retry.
- Product create and edit, Product API key secrets and validation, role editor and permission selection.
- Schema text and visual drafts, templates, migration outcomes, adjusted values, usage ranges and history.
- Email builder, SMTP and Clerk settings, read-only and detail routes, breadcrumbs and phone overflow.

Run and record actual verification in the PR; this list is not test evidence.
