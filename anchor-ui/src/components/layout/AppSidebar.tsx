import { AnchorLogo } from "@/components/brand/AnchorLogo";
import {
	NAVIGATION,
	type NavItem,
	type NavScope,
	activeItem,
	entryPath,
	resolvePath,
} from "@/lib/navigation";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Sidebar,
	SidebarItem,
	SidebarSection,
} from "@nanostackorg/design-system";
import { Link } from "@tanstack/react-router";

const NAVIGATION_LABEL: Record<NavScope, string> = {
	product: "Product navigation",
	platform: "Platform navigation",
};

const SCOPES: readonly NavScope[] = ["product", "platform"];

/**
 * Both scopes, the Product's first: a Platform page is one click away from
 * every page, as Echopoint's Organization pages are. Field's `Sidebar` is one
 * navigation landmark, so the scope shows as section labels. The top bar's
 * switcher names the Product, so its first group carries no label.
 */
export function AppSidebar({
	pathname,
	productId,
}: {
	pathname: string;
	productId: string | undefined;
}) {
	const active = activeItem(pathname)?.item;
	const sections = SCOPES.map((scope) => ({
		scope,
		groups: NAVIGATION.filter((group) => group.scope === scope),
	}));
	return (
		<Sidebar
			label="Main"
			header={
				<Link
					to={ROUTE_PATHS.INDEX}
					aria-label="Anchor"
					className="inline-flex items-center gap-2 rounded-md px-1.5 py-1 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
				>
					<AnchorLogo size="lg" />
					<span className="text-md font-semibold">Anchor</span>
				</Link>
			}
		>
			{sections.map((section) => (
				<div
					key={section.scope}
					// biome-ignore lint/a11y/useSemanticElements: a nav group, not a form fieldset, as in Echopoint's sidebar
					role="group"
					aria-label={NAVIGATION_LABEL[section.scope]}
					className="flex flex-col gap-5"
				>
					{section.groups.map((group, index) => (
						<SidebarSection
							key={group.id}
							label={
								section.scope === "product" && index === 0
									? undefined
									: group.title
							}
						>
							{group.items.map((item) => (
								<SidebarItem
									key={item.title}
									href={resolvePath(entryPath(item), productId)}
									icon={navigationIcon(item)}
									active={item === active}
								>
									{item.title}
								</SidebarItem>
							))}
						</SidebarSection>
					))}
				</div>
			))}
		</Sidebar>
	);
}

function navigationIcon(item: NavItem) {
	const Icon = item.icon;
	return <Icon aria-hidden="true" />;
}
