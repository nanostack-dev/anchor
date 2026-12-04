# UI system and design-system consumer rule

Read this when you build or change UI: a screen, a product component, toasts, theme or tokens. Anchor is built on **Field** (`@nanostackorg/design-system` 1.x), the same design system and the same shell as Echopoint's frontend. Field's own documentation is the reference for every component: the website (https://nanostack-dev.github.io/nanostack-design-system/) or, offline, `node_modules/@nanostackorg/design-system/dist/llms/components/<slug>.md`, generated from the installed version. Read the design system's current source from its repository's `origin/main`, never an app's installed `dist` when you reconcile behaviour.

## Consumer rule

- **One entry point.** Import components only from `@nanostackorg/design-system`. The stylesheets are imported once in `src/styles.css`. There are no subpath imports; `nanostack/no-deep-imports` fails them.
- **Closed components.** Never pass `className` or `style` to a Field component; only `Box` is open, and only inside product component files. ESLint (`nanostack/no-style-props`) fails it. To place a component, wrap it in a plain element or use `Stack`, `Inline` and `Grid` (`gap` takes scale keys: `1` is 4 px, `4` is 16 px). Never select Field's `ns-*` classes or `--_*` properties from product code, tests included (`nanostack/no-internal-classes`).
- **Parts are props.** `<Card title actions footer>`, `<Dialog title description footer onSubmit>`, `<Field label description error>{control}</Field>`, `<Menu trigger>` with `MenuItem`s, `<Select items>`, `<PageHeader title description actions tabs>`, `<EmptyState title description actions>`. Read the component page before using one.
- **Pages and routes** compose components with props only: no `className` or `style` in `src/pages` and `src/routes` (`pnpm check:ui`). Product visuals go in a typed component under `src/components/<domain>`.
- **Before you build a component,** check Field. The same use case with another look takes Field's component or a variant requested in the design-system repository. A meaning only Anchor has (a license field, a resource-type tree, a permission picker, an email template) is a product component. A part a second product would use unchanged belongs in Field: open the request there instead of copying it.
- **A product component is closed too.** It exposes typed variants, composes Field components by their props, and styles its own markup with Tailwind and Field tokens. It never restyles a Field component.
- **Router links.** `AppDesignSystemProvider` (`src/components/layout/theme/AppDesignSystemProvider.tsx`) mounts Field's provider once in `src/main.tsx` with `linkComponent={RouterLink}` (`src/components/layout/router-link.tsx`), so `ButtonLink`, `Link`, `MenuLinkItem`, `Card href`, `Tab href` and sidebar items use the router and keep search parameters and fragments. Dialogs, menus, sheets and toasts portal inside it, which is how they get the theme. Stories wrap the same provider (`src/lib/storybook/story-router.tsx`).

## Tokens and Tailwind

- Product markup keeps Tailwind v4, with Field's theme. `src/styles.css` imports `layers.css` first (layer order: Tailwind's preflight below Field, utilities above), then `tailwindcss`, Field's `fonts.css`, `styles.css` and `tailwind.css`. Field's Tailwind theme resets the palette, radii, shadows and fonts, so only Field's names compile:
  - surfaces: `bg-canvas` (the page), `bg-surface` (cards, controls), `bg-raised` (popovers), `bg-subtle`, `bg-sunken`, `bg-hover`, `bg-pressed`, `bg-selected`;
  - text: `text-fg`, `text-fg-muted`, `text-fg-subtle` (placeholders and timestamps only), `text-fg-link`;
  - borders: `border-border`, `border-border-subtle`, `border-border-strong`, `border-border-control`, `ring-border-focus`;
  - each tone (`accent`, `critical`, `success`, `warning`, `info`): `-solid`, `-solid-hover`, `-soft`, `-soft-hover`, `-border`, `-text`, `-on-solid`; charts: `data-1` to `data-6` (`var(--ns-color-data-N)` in Recharts);
  - radius `rounded-xs` … `rounded-xl`, shadows `shadow-xs` … `shadow-lg`, type `text-xs` … `text-5xl` (`text-md` is the body size).
- `pnpm lint:field` (ESLint, part of `pnpm check`) fails the 0.3 shadcn names (`text-muted-foreground`, `bg-primary`, `bg-card` …), raw palette colours, arbitrary colours and `dark:` variants, besides Field's three consumer rules. A class that compiles to nothing fails silently, so stay on the names above.
- **Solid tokens, never opacity on a token.** `border-border/50`, `text-fg/80` or `ring-border-focus/30` stay the same under higher contrast, so edges and text that should strengthen do not. Pick the solid token for the role. Do not dim content with `opacity-*` to show a state such as refreshing: muted text falls below 4.5:1.
- **Focus** on a custom control is a solid outline: `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus`.
- Status tones show status and nothing else. The accent marks the one primary action of a view (`variant="solid" tone="accent"`), selection and focus.

## Theme

- Anchor has light, dark and higher-contrast themes. The person's choice is app-owned: `ThemeSettingProvider` (`src/components/layout/theme/ThemeSetting.tsx`, mounted in `src/main.tsx`) stores the theme (`light`, `dark`, `system`) under `nanostack-theme` and the contrast (`standard`, `more`) under `nanostack-theme-contrast`, the same keys as Echopoint. It resolves `system` against the operating system and writes `data-ns-theme` and `data-ns-contrast` on `<html>`; Field's provider receives the same values. Read it with `useThemeSetting()` (`theme-setting-context.ts`).
- The top bar's `ThemeMenu` changes both; the `d` key toggles light and dark outside text fields (`ThemeShortcut.tsx`). The pre-paint script in `index.html` reads the same keys, so the first frame is already in the right theme.
- Product colour that must differ in dark goes in CSS under `[data-ns-theme="dark"]`, never a `dark:` class. Product CSS that changes for higher contrast keys on `[data-ns-contrast="more"]`.
- Check a visual change in light, dark and both higher-contrast themes.

## Shell and scope

The shell copies Echopoint's, with Anchor's two levels: the **Product** takes the place of Echopoint's Workspace and the **Platform** the place of its Organization ([ADR-0027](../../docs/adr/0027-admin-ui-scopes-pages-by-product-like-echopoint-workspaces.md)).

- `src/lib/navigation.ts` is the one table of the navigation: groups with a `scope` (`product` or `platform`), entries with an icon, a path or link tabs, and `activeFor` prefixes that light an entry on its detail pages. The sidebar, the top bar title, the route tabs, detail-page breadcrumbs and the Product switch read it. Add a new page there.
- `src/components/layout/AuthenticatedLayout.tsx` composes the shell: Field's `AppShell` (`app-shell.tsx`, the Anchor mark in the phone top bar), `AppSidebar` (one `nav` named "Main", with "Product navigation" then "Platform navigation" groups; the first Product group has no label because the switcher names the Product), and the top bar (`TopBar`: scope switcher, page title, `ThemeMenu`, `AccountMenu`). Below 768 px Field draws the "Open navigation" drawer.
- `ScopeSwitcher` reads `Platform / <Product>` and is named "Switch product, current: Platform, <Product>". Its menu lists the Products as radio items, then "Create product" and "All products". The selected Product stays in `localStorage` (`selectedProductId`, `src/context/product/ProductContext.tsx`), not in the URL.
- Switching Product on a Product page lands on the list that page belongs to; on a Platform page it stays. Product pages are keyed on the Product id, so nothing the previous Product loaded stays mounted; Platform pages are not, so they keep their state (a half-typed search) while the Products load or change. A Product page with no Product shows `ProductRequired`.
- Sibling routes of one entry are link tabs (`RouteTabs`) above the page: Organizations, Roles & permissions, Licensing, Email and Platform users. They show on a tab's own page, not on the detail pages under it; a detail page gets a breadcrumb back to its list from `Page`.

## Patterns

- **Pages.** A route page renders `Page` (`src/components/common/Page.tsx`): content stops at 1328 px (`narrow` keeps the same left edge and caps a form at 640 px, Field's form width), and `Page` renders Field's `PageHeader` when given a `title`. The page title matches its sidebar entry or tab. A list's one primary action ("Create role") goes in `Page`'s `actions`, never above the table or in its toolbar; when the table component owns the dialog or mutation, the page owns only its open state. On a detail or create page `Page` derives the breadcrumb back to its list; pass `breadcrumb={[{ label, href }, { label }]}` when the record has a name. Create and settings pages with sections use `FormSection` and `FormActions`.
- **Surfaces.** A framed panel is a `Card`; rows that reach the edge are a `Card padding="none"` around a `Table`, or `AnchorDataTable`. Never hand-build a `rounded-* border bg-surface` frame next to Field's cards. Keep one surface owner per region: a table, card, alert or empty state never gets a second card around it.
- **Tables.** `AnchorDataTable` (`src/components/common/datatable/`) keeps TanStack Table v8 for controlled server pagination, sorting and filtering, column visibility, page and all-matching selection and bulk actions with partial-failure retry, and renders Field's `Table` parts, as Echopoint's own TanStack adapter does. Field's `DataTable` has no server paging or all-matching selection and is not a drop-in replacement. Bulk actions stay page-scoped and preserve partial-failure retry. Row actions are one `IconButton` (`DotsThreeIcon`, "Actions for <name>") opening a `Menu`: view, edit and other items, then a separator and the critical delete, which opens one controlled `ConfirmDialog` per table. A first-use empty state says what the rows are for through `empty={{ description }}`; it never repeats the header's primary action. On a phone the table scrolls sideways inside its card; data cells keep a minimum width instead of breaking words. Free text that can run long (an email subject) sets the column's `meta: { truncate: true }`: the cell shows one line ending in an ellipsis and keeps its share of the width; give it a `title` with the full value. Emails and dates stay on one line (`whitespace-nowrap`, `DateTime`).
- **Lists and choices.** `Table` for a few static rows, `AnchorDataTable` when people sort, select or open rows, `DescriptionList` for the attributes of one object. `Select` for up to about fifteen known options, `Combobox` for longer or server-loaded lists, `RadioGroup` for two to four options to compare, `SegmentedControl` for switching a view. Every list shows its empty (`EmptyState`), loading (`Skeleton`) and error (`Alert` with Retry) states.
- **Dialogs and confirmations.** A dialog holds at most three fields and passes `onSubmit`; its title is a verb phrase and its primary button repeats the verb and shows `loading` while the request runs. Anything larger is a page. An irreversible action uses `ConfirmDialog` with a question title naming the object.
- **Toasts.** `const toast = useToast()`, then `toast.show({ title, description, tone })`. The provider mounts the toaster. An error that needs action belongs in an inline `Alert` (`FormAlert` adapts API errors), not a toast.
- **Forms.** Local form state with TanStack Form and the generated Zod schemas; a field is `<Field label error={fieldErrorMessage(field)}>` around one control (`src/components/common/FormValidationError.tsx`). Write-only fields (passwords, secrets) are never pre-populated from a server response.
- **Scroll regions** are Field's `ScrollArea` with a `label`, never a div with `overflow-y-auto` (`pnpm check:ui` fails it; horizontal-only overflow stays allowed).
- **Copy** is sentence case everywhere a person reads it: titles, buttons, menu items, column headers, field labels, empty states and toasts. Proper nouns (Anchor, Clerk, SMTP, API, ID) keep their capitals. `StatusBadge` shows raw enum values in sentence case. Mark only optional fields, with `Field optional`; identifiers (permission names, field keys, IDs) are mono, and a truncated ID gets a `CopyButton`.
- **Icons** are Phosphor (`@phosphor-icons/react`), passed as elements: `leading={<PlusIcon />}`.

## Known gaps in Field

Anchor works around these until the design system covers them; each is a request for the design-system repository, not something to patch locally:

- No stepper: role create and edit are one page of `FormSection`s instead of a wizard.
- No multi-value listbox or multi-select `Combobox`: `FacetedFilter` is a `Popover` of checkboxes with a search field past eight options (a `Menu` of radio items for one value), without custom values.
- No date-range picker: `DateRangeFilter` uses two date inputs. No chart kit: usage charts stay Recharts coloured with `var(--ns-color-data-N)`. No character counter: limits go in the field description.
- `Select`'s popup, not its listbox, scrolls, and a long `Menu` popup cannot take focus, so both fail axe `scrollable-region-focusable` past about fifteen options; long choices use `Combobox` (`ResourceTypeSelect`).
- `Combobox`: its "Show options" button takes the field label as its name, `onInputValueChange` drops the reason (typing or picking), so `SearchPicker` ignores the echo of its own selection, and an open list hides focusable siblings (`aria-hidden-focus`).
- `Pagination` has no total, `TableRow` no `onClick` (`AnchorDataTable` opens rows through one click handler on its wrapper), `CopyButton` no disabled state, there is no icon-only `ButtonLink`, and `Tooltip` cannot describe a disabled control. `Text truncate` clips only a block element (`as="div"` or `"p"`, or a flex or grid child): an inline `span` keeps running past its box.

## Verification

`pnpm check` runs Biome, `lint:field` (ESLint: Field's consumer rules and the token rules), `check:ui` (page composition, palette colours, scroll regions) and `check:e2e`. `pnpm typecheck` checks both TS projects; build alone does not check types. Run unit tests, the production build and `pnpm test-storybook` before pushing.

The Storybook Vitest project explicitly installs the Tailwind plugin; it does not inherit the app plugin list. Test roles, accessible names, keyboard and focus, and user-visible behaviour. Mutating Playwright e2e runs only against a local backend and disposable database.

Capture matched before/after image pairs with identical fixtures, viewport and theme (`pnpm ui-shot <story-id>` for stories). Attach them to the PR; never commit them. Update this guide when the provider, styling, shell or folder conventions change.
