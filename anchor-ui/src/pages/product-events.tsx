import { getProductOptions } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { ProductEventsForm } from "@/components/product/ProductEventsForm";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState } from "@nanostackorg/design-system";
import { WebhooksLogoIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";

export default function ProductEventsPage() {
	const { currentProduct, refreshProducts } = useProduct();
	const productQuery = useQuery({
		...getProductOptions({
			path: { product_id: currentProduct?.id ?? "" },
		}),
		enabled: Boolean(currentProduct),
		refetchInterval: 30_000,
	});

	return (
		<Page
			title="Events"
			description="Anchor sends this product's events, signed, to the endpoint you save."
			narrow
		>
			{currentProduct ? (
				<ProductEventsForm
					key={currentProduct.id}
					product={productQuery.data ?? currentProduct}
					onSaved={refreshProducts}
				/>
			) : (
				<EmptyState
					icon={<WebhooksLogoIcon />}
					title="No product selected"
					description="Pick a product from the top bar to choose where its events go."
				/>
			)}
		</Page>
	);
}
