import { ROUTE_PATHS } from "@/routes/routePaths";
import { Tab, TabList, Tabs } from "@nanostackorg/design-system";
import { useLocation } from "@tanstack/react-router";

const licenseTabs = [
	{ segment: "usage", label: "Usage" },
	{ segment: "changes", label: "Changes" },
	{ segment: "values", label: "Values" },
] as const;

export function OrganizationLicenseTabs({
	organizationId,
}: { organizationId: string }) {
	const { pathname } = useLocation();
	const segment = pathname.split("/").pop();
	const activeSegment = licenseTabs.some((tab) => tab.segment === segment)
		? (segment as string)
		: "usage";
	return (
		<Tabs value={activeSegment}>
			<TabList label="License sections" size="sm">
				{licenseTabs.map((tab) => (
					<Tab
						key={tab.segment}
						value={tab.segment}
						href={`${ROUTE_PATHS.ORGANIZATION_LICENSE_DETAIL.replace("$organizationId", encodeURIComponent(organizationId))}/${tab.segment}`}
					>
						{tab.label}
					</Tab>
				))}
			</TabList>
		</Tabs>
	);
}
