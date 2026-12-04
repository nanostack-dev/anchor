import { Page } from "@/components/common/Page";
import { ProductApiKeyDatatable } from "@/components/product/apikey/ProductApiKeyDatatable";
import { useProduct } from "@/hooks/useProduct";
import { EmptyState } from "@nanostackorg/design-system";
import { KeyIcon } from "@phosphor-icons/react";

export default function ResourcePage() {
	const { currentProduct } = useProduct();
	return (
		<Page
			title="API Keys"
			description={
				currentProduct
					? `Manage api keys for ${currentProduct.name}`
					: undefined
			}
		>
			{currentProduct ? (
				<ProductApiKeyDatatable productId={currentProduct.id} />
			) : (
				<EmptyState
					icon={<KeyIcon />}
					title="Select a product"
					description="Please select a product to manage api keys."
				/>
			)}
		</Page>
	);
}
