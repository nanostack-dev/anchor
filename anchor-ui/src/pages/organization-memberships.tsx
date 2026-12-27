import type { ProductOrganizationResponse } from "@/client";
import { Page } from "@/components/common/Page";
import { OrganizationMembershipDatatable } from "@/components/organization/OrganizationMembershipDatatable";
import { OrganizationPicker } from "@/components/organization/OrganizationPicker";
import { OrganizationInvitationDatatable } from "@/components/organization/invitation/OrganizationInvitationDatatable";
import {
	Card,
	EmptyState,
	Stack,
	Tab,
	TabList,
	TabPanel,
	Tabs,
} from "@nanostackorg/design-system";
import { BuildingsIcon } from "@phosphor-icons/react";
import { useState } from "react";

export default function OrganizationMembershipsPage() {
	const [organization, setOrganization] =
		useState<ProductOrganizationResponse | null>(null);
	const [view, setView] = useState("members");

	return (
		<Page
			title="Members"
			description="Members and invitations of the product's organizations."
		>
			<Stack gap={6}>
				<OrganizationPicker
					value={organization}
					onValueChange={setOrganization}
				/>
				{organization ? (
					<Tabs value={view} onValueChange={setView}>
						<TabList label="Members views">
							<Tab value="members">Members</Tab>
							<Tab value="invitations">Invitations</Tab>
						</TabList>
						<TabPanel value="members">
							<OrganizationMembershipDatatable
								organizationId={organization.id}
							/>
						</TabPanel>
						<TabPanel value="invitations">
							<OrganizationInvitationDatatable
								organizationId={organization.id}
							/>
						</TabPanel>
					</Tabs>
				) : (
					<Card>
						<EmptyState
							size="sm"
							icon={<BuildingsIcon />}
							title="No organization selected"
							description="Select an organization to see the people in it and the invitations it has sent."
						/>
					</Card>
				)}
			</Stack>
		</Page>
	);
}
