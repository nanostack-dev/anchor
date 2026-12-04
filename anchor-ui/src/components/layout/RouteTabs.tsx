import type { NavItem, NavTab } from "@/lib/navigation";
import { Tab, TabList, Tabs } from "@nanostackorg/design-system";

/**
 * The tab bar of an entry with sibling pages, lined up with the page under
 * it (`Page` pads inside the same width cap).
 */
export function RouteTabs({
	item,
	current,
}: {
	item: NavItem;
	current: NavTab;
}) {
	return (
		<div className="w-full shrink-0">
			<div className="mx-auto w-full max-w-[83rem] px-4 pt-4 lg:px-6 lg:pt-6">
				<Tabs value={current.to}>
					<TabList label={`${item.title} pages`}>
						{item.tabs?.map((tab) => (
							<Tab key={tab.to} value={tab.to} href={tab.to}>
								{tab.title}
							</Tab>
						))}
					</TabList>
				</Tabs>
			</div>
		</div>
	);
}
