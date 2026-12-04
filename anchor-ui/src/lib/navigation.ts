import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	BuildingsIcon,
	EnvelopeSimpleIcon,
	GearSixIcon,
	HouseIcon,
	type Icon,
	KeyIcon,
	ListChecksIcon,
	PlugsIcon,
	ScrollIcon,
	ShieldCheckIcon,
	SquaresFourIcon,
	UserGearIcon,
	UsersIcon,
	WebhooksLogoIcon,
} from "@phosphor-icons/react";

/**
 * What a group's pages apply to: the selected Product, or the Platform Tenant
 * as a whole. Echopoint's shell has the same two levels as Workspace and
 * Organization; the sidebar lists the Product's pages first and the
 * Platform's under their own heading.
 */
export type NavScope = "product" | "platform";

export interface NavTab {
	readonly title: string;
	readonly to: string;
	readonly exactMatch?: boolean;
}

export interface NavItem {
	readonly title: string;
	readonly icon: Icon;
	/** The page the entry opens. An entry with tabs opens its first tab. */
	readonly to?: string;
	readonly exactMatch?: boolean;
	/** Sibling pages, each its own route, shown as tabs of one entry. */
	readonly tabs?: readonly NavTab[];
	/** A path whose pages also light the entry: detail pages under it. */
	readonly activeFor?: readonly string[];
}

export interface NavGroup {
	readonly id: string;
	readonly title: string;
	readonly scope: NavScope;
	readonly items: readonly NavItem[];
}

export const NAVIGATION: readonly NavGroup[] = [
	{
		id: "product",
		title: "Product",
		scope: "product",
		items: [
			{
				title: "Dashboard",
				to: ROUTE_PATHS.INDEX,
				exactMatch: true,
				icon: HouseIcon,
			},
			{
				title: "Organizations",
				icon: BuildingsIcon,
				tabs: [
					{ title: "Organizations", to: ROUTE_PATHS.ORGANIZATIONS },
					{ title: "Members", to: ROUTE_PATHS.ORGANIZATION_MEMBERSHIPS },
					{ title: "API keys", to: ROUTE_PATHS.ORGANIZATIONS_APIS_KEYS },
					{ title: "Licenses", to: ROUTE_PATHS.ORGANIZATION_LICENSE },
				],
				activeFor: ["/organizations/license/"],
			},
			{
				title: "Product users",
				to: ROUTE_PATHS.PRODUCT_USERS,
				icon: UsersIcon,
			},
			{
				title: "Roles & permissions",
				icon: ShieldCheckIcon,
				tabs: [
					{ title: "Resource types", to: ROUTE_PATHS.PRODUCT_RESOURCE_TYPES },
					{ title: "Roles", to: ROUTE_PATHS.PRODUCT_ROLES },
					{
						title: "Permissions",
						to: ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS,
					},
				],
				activeFor: ["/products/resources/"],
			},
			{
				title: "Licensing",
				icon: ScrollIcon,
				tabs: [
					{ title: "Schema", to: ROUTE_PATHS.PRODUCT_LICENSE_SCHEMA },
					{ title: "Templates", to: ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATES },
				],
				activeFor: ["/products/licensing/"],
			},
			{
				title: "Email",
				icon: EnvelopeSimpleIcon,
				tabs: [
					{ title: "Templates", to: ROUTE_PATHS.EMAIL_TEMPLATES },
					{ title: "Send history", to: ROUTE_PATHS.EMAIL_SENDS },
				],
				activeFor: ["/products/email/"],
			},
			{
				title: "Events",
				to: ROUTE_PATHS.PRODUCT_EVENTS,
				icon: WebhooksLogoIcon,
			},
		],
	},
	{
		id: "product-settings",
		title: "Product settings",
		scope: "product",
		items: [
			{
				title: "General",
				to: ROUTE_PATHS.PRODUCT_EDIT,
				icon: GearSixIcon,
			},
			{
				title: "Product API keys",
				to: ROUTE_PATHS.PRODUCT_API_KEYS,
				icon: KeyIcon,
				activeFor: ["/products/product-api-keys/"],
			},
			{
				title: "Anchor permissions",
				to: ROUTE_PATHS.PRODUCT_PERMISSIONS,
				icon: ListChecksIcon,
			},
			{
				title: "Integrations",
				to: ROUTE_PATHS.PRODUCT_INTEGRATIONS,
				icon: PlugsIcon,
				activeFor: [
					ROUTE_PATHS.PLATFORM_INTEGRATIONS,
					ROUTE_PATHS.INTEGRATION_CLERK,
					"/platform/$productId/",
				],
			},
		],
	},
	{
		id: "platform",
		title: "Platform",
		scope: "platform",
		items: [
			{
				title: "Products",
				to: ROUTE_PATHS.PRODUCTS,
				exactMatch: true,
				icon: SquaresFourIcon,
			},
			{
				title: "Platform users",
				icon: UserGearIcon,
				tabs: [
					{ title: "Users", to: ROUTE_PATHS.PLATFORM_USERS, exactMatch: true },
					{ title: "Invitations", to: ROUTE_PATHS.PLATFORM_INVITATIONS },
				],
			},
		],
	},
];

const OTHER_TITLES: Record<string, string> = {
	[ROUTE_PATHS.SETTINGS_USER]: "Account settings",
	[ROUTE_PATHS.SETTINGS_APP]: "App settings",
};

/** Fills a path's `$productId` with the selected Product. */
export function resolvePath(path: string, productId: string | undefined) {
	return path.replace("$productId", productId ?? "");
}

function pathExpression(pattern: string, prefix: boolean) {
	const body = pattern
		.replace(/[.*+?^{}()|[\]\\]/g, "\\$&")
		.replace(/\$[A-Za-z]+/g, "[^/]+");
	return new RegExp(`^${body}${prefix ? "" : "$"}`);
}

function matchesPath(pattern: string, pathname: string) {
	return pathExpression(pattern, false).test(pathname);
}

/**
 * True on the page itself and, unless `exactMatch`, on the pages under it.
 * A pattern ending in `/` matches only the pages under it.
 */
export function isRouteActive(
	pathname: string,
	to: string,
	exactMatch = false,
) {
	if (matchesPath(to, pathname)) return true;
	if (exactMatch || to === "/") return false;
	return pathExpression(to.endsWith("/") ? to : `${to}/`, true).test(pathname);
}

function isItemOwnPage(pathname: string, item: NavItem) {
	return (
		(item.to ? isRouteActive(pathname, item.to, item.exactMatch) : false) ||
		(item.tabs?.some((tab) =>
			isRouteActive(pathname, tab.to, tab.exactMatch),
		) ??
			false)
	);
}

export function isItemActive(pathname: string, item: NavItem) {
	return activeItem(pathname)?.item === item;
}

/** The page an entry opens: its own path, or its first tab's. */
export function entryPath(item: NavItem) {
	return item.to ?? item.tabs?.[0]?.to ?? "/";
}

/**
 * The entry that owns the page on screen. An entry's own pages and tabs win
 * over another entry's `activeFor` prefix (`/platform/users` is not a
 * Product's integration page).
 */
export function activeItem(pathname: string) {
	const entries = NAVIGATION.flatMap((group) =>
		group.items.map((item) => ({ group, item })),
	);
	return (
		entries.find(({ item }) => isItemOwnPage(pathname, item)) ??
		entries.find(({ item }) =>
			item.activeFor?.some((path) => isRouteActive(pathname, path)),
		)
	);
}

/** The scope of the page on screen; pages outside the navigation are Platform. */
export function navigationScopeOf(pathname: string): NavScope {
	return activeItem(pathname)?.group.scope ?? "platform";
}

/**
 * The tabbed entry and the tab on screen, when the page is one of an entry's
 * tabs. Detail pages under a tab resolve to none, so they show no tab bar.
 */
export function tabbedPageOf(pathname: string) {
	for (const group of NAVIGATION) {
		for (const item of group.items) {
			const tab = item.tabs?.find((each) => matchesPath(each.to, pathname));
			if (tab) return { item, tab };
		}
	}
	return undefined;
}

/** The title of the page on screen, for the top bar. */
export function pageTitleOf(pathname: string) {
	const tabbed = tabbedPageOf(pathname);
	if (tabbed) return tabbed.item.title;
	return activeItem(pathname)?.item.title ?? OTHER_TITLES[pathname] ?? "Anchor";
}

/**
 * Where a Product switch lands: the list the person is on when it is a
 * Product page (a detail page resolves to its list, which every Product has),
 * the same page otherwise.
 */
export function productSwitchTarget(pathname: string) {
	const found = activeItem(pathname);
	if (!found || found.group.scope !== "product") return undefined;
	const tabbed = tabbedPageOf(pathname);
	if (tabbed) return tabbed.tab.to;
	const tab = found.item.tabs
		?.filter((each) => isRouteActive(pathname, each.to))
		.sort((a, b) => b.to.length - a.to.length)[0];
	return tab?.to ?? entryPath(found.item);
}
