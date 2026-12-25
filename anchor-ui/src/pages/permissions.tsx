import { Page } from "@/components/common/Page";
import { ProductPermissionDatatable } from "@/components/product/permissions/ProductPermissionDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { EmptyState } from "@nanostackorg/design-system";

export default function PermissionsPage() {
	const { currentProduct } = useProduct();

	if (!currentProduct) {
		return (
			<Page>
				<EmptyState
					title="Select a product"
					description="Select a product in the top bar to see the Anchor permissions its API keys can hold."
				/>
			</Page>
		);
	}

	return (
		<Page
			title="Anchor permissions"
			description="The permissions a product API key can hold to manage this product in Anchor."
			pageInfo={{
				title: "System permissions",
				description:
					"Anchor defines and maintains these permissions. They can only be assigned to product API keys and control access to Anchor itself.",
				linkTo: ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS,
				linkText: "See the permissions of your own resources",
			}}
		>
			<ProductPermissionDatatable productId={currentProduct.id} />
		</Page>
	);
}
