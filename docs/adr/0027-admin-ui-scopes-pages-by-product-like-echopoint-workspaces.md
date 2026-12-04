# ADR-0027: The admin UI scopes pages by Product, as Echopoint scopes them by Workspace

- **Status:** Accepted
- **Date:** 2026-12-03
- **Context:** anchor-ui migration to Field, the Nanostack design system 1.0 (`@nanostackorg/design-system` 1.0.0-beta.3); Echopoint's frontend, migrated first, is the reference shell.

## Context

Anchor's admin UI has two levels of pages. Platform pages (Products, Platform Users, platform invitations) concern the Platform Tenant as a whole. Every other page (Organizations, Product Users, roles and permissions, licensing, email, events, Product API keys, integrations) concerns one Product. Before this change the sidebar listed both levels as six flat groups with second-level submenus, the Product pages were greyed out with no Product selected, and the selected Product was a "Working on:" dropdown with a refresh button in the top bar.

Field's `AppShell` has no second sidebar level and no disabled item: it expects one level of entries, tabs on the page for siblings, and a scope switcher in the top bar. Echopoint solved the same two-level problem (Organization, then Workspace): a switcher reading `Organization / Workspace`, the Workspace's pages first in the sidebar with the Organization's under their own heading, link tabs for sibling pages, and a switch that keeps the person on the same list and remounts the page.

## Decision

1. **Product takes the Workspace's place; the Platform takes the Organization's.** The top bar's switcher reads `Platform / <Product>`, names itself "Switch product, current: Platform, <Product>", lists every Product as a radio group, and offers "New product" and "All products". The Platform Tenant is a fixed first level because a deployment has one.
2. **Navigation is one table** (`anchor-ui/src/lib/navigation.ts`): groups with a `scope` of `product` or `platform`, entries with an icon, a path or link tabs, and `activeFor` prefixes for detail pages. The sidebar, the top bar title, the route tabs, the breadcrumbs of detail pages and the switch target all read it. The Product's groups come first (the first one unlabelled, then "Product settings"); "Platform" follows. The former submenus become link tabs: Organizations (Organizations, Members, API keys, Licenses), Roles & permissions (Resource types, Roles, Permissions), Licensing (Schema, Templates), Email (Templates, Send history) and Platform users (Users, Invitations).
3. **Switching keeps the person on the same list.** On a Product page the switch lands on the list the page belongs to (a role's detail page lands on Roles of the other Product); on a Platform page it stays. Product pages are keyed on the Product id, so nothing the previous Product loaded stays mounted; Platform pages are not, so they keep their state (a half-typed search) while the Products load or change.
4. **The selected Product stays out of the URL.** It stays in `localStorage` (`selectedProductId`), as Echopoint keeps the Workspace in client state. Routes, e2e specs and the coverage matrix keep their paths.
5. **A Product page with no Product shows a "Create your first product" or "Select a product" state** instead of greyed-out navigation.

## Alternatives

- **Put the Product id in every path** (`/products/$productId/organizations`). Links would be shareable across Products, but every route, the e2e inventory and its coverage matrix would change, and Echopoint does not do it. Rejected for this migration; it can be revisited on its own.
- **Keep the six groups and submenus with a custom sidebar.** It would need product CSS over Field's sidebar, which the design system's consumer rule forbids, and it would differ from Echopoint.

## Consequences

- Both admin UIs share one shell model, so a change to Field's `AppShell` or to the switcher pattern lands in both the same way.
- A new page is added to `navigation.ts`; its scope decides where it is listed and how a Product switch treats it. A detail page needs no entry when it sits under an entry's path or `activeFor` prefix.
- Tests and stories address the switcher by its accessible name (`e2e/support/ui.ts` `selectProduct`).
- The Platform Tenant has no name in the API, so the switcher says "Platform". If the API gains a tenant name, the switcher can show it.
