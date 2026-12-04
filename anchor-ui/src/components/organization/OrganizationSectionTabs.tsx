import { ROUTE_PATHS } from "@/routes/routePaths";
import { Tab, TabList, Tabs } from "@nanostackorg/design-system";

export type OrganizationSection = "license" | "roles";

const sections: { id: OrganizationSection; label: string; path: string }[] = [
	{
		id: "license",
		label: "License",
		path: ROUTE_PATHS.ORGANIZATION_LICENSE_DETAIL,
	},
	{ id: "roles", label: "Roles", path: ROUTE_PATHS.ORGANIZATION_ROLES },
];

export function OrganizationSectionTabs({
	organizationId,
	active,
}: {
	organizationId: string;
	active: OrganizationSection;
}) {
	return (
		<Tabs value={active}>
			<TabList label="Organization sections">
				{sections.map((section) => (
					<Tab
						key={section.id}
						value={section.id}
						href={section.path.replace(
							"$organizationId",
							encodeURIComponent(organizationId),
						)}
					>
						{section.label}
					</Tab>
				))}
			</TabList>
		</Tabs>
	);
}
