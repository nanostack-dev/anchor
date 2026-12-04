import { Page } from "@/components/common/Page";
import { OrganizationDatatable } from "@/components/organization/OrganizationDatatable";

export default function OrganizationsPage() {
	return (
		<Page
			title="All organizations"
			description="Every organization in the selected product."
		>
			<OrganizationDatatable />
		</Page>
	);
}
