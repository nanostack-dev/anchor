import { NAVIGATION, isRouteActive, tabbedPageOf } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { Breadcrumb, PageHeader } from "@nanostackorg/design-system";
import { useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { PageInfo, type PageInfoProps } from "./PageInfo";

type PageVariant = "full" | "wide" | "narrow" | "default";

export interface PageCrumb {
	label: string;
	href?: string;
}

type PageProps = {
	children: ReactNode;
	title?: string;
	description?: ReactNode;
	actions?: ReactNode;
	/** A row under the description: status badges, the owner, dates. */
	meta?: ReactNode;
	/** Tabs under the header, for a detail page with link tabs. */
	tabs?: ReactNode;
	/**
	 * The path back to the list on a detail or create page. Defaults to the
	 * list the page belongs to; pass `false` for none. Top-level pages, the
	 * sidebar's and their tabs', show none.
	 */
	breadcrumb?: PageCrumb[] | false;
	/** Deprecated alias of `breadcrumb={false}`. */
	breadCrumbs?: boolean;
	/**
	 * `default` (the reading width of a form or a detail), `wide` and `full`
	 * cap at Echopoint's standard page width; `narrow` caps a short form.
	 */
	variant?: PageVariant;
	pageInfo?: PageInfoProps;
};

// Caps include the lg:p-6 gutter, so content stops at 1280px, as in Echopoint.
const variantWidth: Record<PageVariant, string> = {
	full: "max-w-[83rem]",
	wide: "max-w-[83rem]",
	default: "max-w-[83rem]",
	narrow: "max-w-[83rem] *:max-w-[40rem]",
};

/** The list a detail page belongs to: its tab, or its sidebar entry. */
function parentCrumb(pathname: string): PageCrumb | undefined {
	if (tabbedPageOf(pathname)) return undefined;
	for (const group of NAVIGATION) {
		for (const item of group.items) {
			if (item.to && isRouteActive(pathname, item.to, true)) return undefined;
			const tab = item.tabs
				?.filter((each) => isRouteActive(pathname, each.to))
				.sort((a, b) => b.to.length - a.to.length)[0];
			if (tab) return { label: tab.title, href: tab.to };
			if (
				item.to &&
				!item.to.includes("$") &&
				item.to !== "/" &&
				isRouteActive(pathname, item.to)
			)
				return { label: item.title, href: item.to };
		}
	}
	return undefined;
}

/**
 * The frame of a route page: width cap, gutter and gap, then Field's
 * `PageHeader` when the page has a title. The same frame as Echopoint's
 * `Page` (apps/frontend/src/components/page.tsx).
 */
export function Page({
	children,
	title,
	description,
	actions,
	meta,
	tabs,
	breadcrumb,
	breadCrumbs = true,
	variant = "default",
	pageInfo,
}: PageProps) {
	const location = useLocation();
	const parent = parentCrumb(location.pathname);
	const given = breadcrumb || undefined;
	const crumbs =
		breadcrumb === false || !breadCrumbs
			? undefined
			: given
				? given.at(-1)?.href && typeof title === "string"
					? [...given, { label: title }]
					: given
				: parent && title
					? [parent, { label: title }]
					: undefined;

	return (
		<section
			data-slot="page"
			data-testid="page-root"
			className={cn(
				"mx-auto flex min-h-full w-full flex-col gap-6 p-4 lg:p-6",
				variantWidth[variant],
			)}
		>
			{title !== undefined ? (
				<PageHeader
					title={title}
					description={description}
					actions={actions}
					meta={meta}
					tabs={tabs}
					breadcrumb={
						crumbs ? (
							<Breadcrumb
								items={crumbs.map((crumb) => ({
									label: crumb.label,
									href: crumb.href,
								}))}
							/>
						) : undefined
					}
				/>
			) : null}
			{pageInfo ? <PageInfo {...pageInfo} /> : null}
			{children}
		</section>
	);
}
