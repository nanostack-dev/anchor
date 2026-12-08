import { Page } from "@/components/common/Page";
import { OrganizationLicenseDatatable } from "@/components/license/OrganizationLicenseDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState } from "@nanostackorg/design-system";
import { BuildingsIcon as Building2 } from "@phosphor-icons/react";

export default function OrganizationLicensePage() {
	const { currentProduct } = useProduct();

	if (!currentProduct) {
		return (
			<Page>
				<EmptyState
					icon={<Building2 />}
					title="No product selected"
					description="Pick a product to see which tier each of its organizations is on."
				/>
			</Page>
		);
	}

	return (
		<Page
			title="Organization licenses"
			description="Which tier each organization is on. Your product instantiates and adjusts a license through the API; moving a set of organizations onto another tier is the only change this page makes."
		>
			<OrganizationLicenseDatatable productId={currentProduct.id} />
		</Page>
	);
}
