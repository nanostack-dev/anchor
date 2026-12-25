import { Page } from "@/components/common/Page";
import { ResourceTypesEditor } from "@/components/product/resource-types/ResourceTypesEditor";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState } from "@nanostackorg/design-system";

export default function ProductResourceTypesPage() {
	const { currentProduct } = useProduct();
	return (
		<Page
			title="Resource types"
			description={
				currentProduct
					? `The kinds of things ${currentProduct.name} protects, from the organization down. Roles and permissions are scoped to one of them.`
					: undefined
			}
		>
			{currentProduct ? (
				<ResourceTypesEditor
					key={currentProduct.id}
					productId={currentProduct.id}
				/>
			) : (
				<EmptyState
					title="Select a product"
					description="Please select a product to manage its resource types."
				/>
			)}
		</Page>
	);
}
