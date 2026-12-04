---
name: anchor-ui-design
description: Anchor UI ownership, Field (Nanostack design system) components, semantic tokens, shell scope, surfaces and feedback. Load before adding, reshaping or reviewing Anchor UI.
---

# Anchor UI design

Read `docs/ui-system.md` for the complete consumer contract, matching Echopoint. Anchor is built on Field 1.x and has light, dark and higher-contrast themes.

1. Search Field's exports and its docs (`node_modules/@nanostackorg/design-system/dist/llms/components/<slug>.md`, current source on the design-system repository's `origin/main`) before adding UI. Import only from `@nanostackorg/design-system`, never a subpath or a local copy.
2. Pages and routes compose closed components by props. Field components accept no `className` or `style` (only `Box`, inside product components) and are never restyled through selectors, children or token overrides. `pnpm lint:field` and `pnpm check:ui` enforce it.
3. Anchor-specific visuals are typed product components built from Field parts, plain elements and Tailwind with Field tokens. A neutral component another product needs belongs in the design system.
4. A new page goes in `src/lib/navigation.ts` with its scope (`product` or `platform`); sibling pages are link tabs, detail pages sit under an entry's path or `activeFor` prefix. Use `Page` for the header and breadcrumb.
5. Use one surface owner per region. Never wrap an existing table, card, alert or empty state in another card. `Page` supplies titles; tables do not repeat them.
6. Use `Skeleton` or `Spinner` for loading, `Alert` (`FormAlert`) and `Field error` for errors, `EmptyState` for empty states, `StatusBadge` or Field `Badge` tones for status, and `useToast()` to confirm. Preserve retry, stale results, pending and disabled actions and accessible feedback.
7. Use Field token utilities (`text-fg-muted`, `bg-surface`, `bg-critical-soft` with `text-critical-text`); no shadcn names, raw palette colours, arbitrary colours, opacity on tokens or `dark:` classes.
8. Test keyboard, focus, overflow and domain behaviour in colocated stories, in light and dark. Run all guide gates; attach matched before/after captures to the PR, never the commit.
