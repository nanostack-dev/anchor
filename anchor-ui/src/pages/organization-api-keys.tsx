import type { ProductOrganizationResponse } from "@/client";
import { Page } from "@/components/common/Page";
import { OrganizationPicker } from "@/components/organization/OrganizationPicker";
import { OrganizationApiKeyDatatable } from "@/components/organization/apikey/OrganizationApiKeyDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { Card, EmptyState, Stack } from "@nanostackorg/design-system";
import { KeyIcon } from "@phosphor-icons/react";
import { useState } from "react";

export default function OrganizationApiKeysPage() {
	const { currentProduct } = useProduct();
	const [organization, setOrganization] =
		useState<ProductOrganizationResponse | null>(null);

	if (!currentProduct) {
		return (
			<Page>
				<EmptyState
					icon={<KeyIcon />}
					title="No product selected"
					description="Select a product to view organization API keys."
				/>
			</Page>
		);
	}

	return (
		<Page
			title="API keys"
			description="API keys issued to organizations in the selected product. They are read only here."
		>
			<Stack gap={6}>
				<OrganizationPicker
					value={organization}
					onValueChange={setOrganization}
				/>
				{organization ? (
					<OrganizationApiKeyDatatable organizationId={organization.id} />
				) : (
					<Card>
						<EmptyState
							size="sm"
							icon={<KeyIcon />}
							title="No organization selected"
							description="Select an organization to review its API keys and granted Anchor permissions."
						/>
					</Card>
				)}
			</Stack>
		</Page>
	);
}
