import { Page } from "@/components/common/Page";
import { ProductApiKeyDatatable } from "@/components/product/apikey/ProductApiKeyDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { ButtonLink, EmptyState } from "@nanostackorg/design-system";
import { KeyIcon, PlusIcon } from "@phosphor-icons/react";

export default function ResourcePage() {
	const { currentProduct } = useProduct();
	return (
		<Page
			title="Product API keys"
			description={
				currentProduct
					? `Manage the API keys your services use to call Anchor for ${currentProduct.name}.`
					: undefined
			}
			actions={
				currentProduct ? (
					<ButtonLink
						variant="solid"
						tone="accent"
						leading={<PlusIcon />}
						href={ROUTE_PATHS.PRODUCT_API_KEY_NEW}
					>
						Create API key
					</ButtonLink>
				) : undefined
			}
		>
			{currentProduct ? (
				<ProductApiKeyDatatable productId={currentProduct.id} />
			) : (
				<EmptyState
					icon={<KeyIcon />}
					title="Select a product"
					description="Select a product in the top bar to manage its API keys."
				/>
			)}
		</Page>
	);
}
