import type { ProductResponse } from "@/client";
import { useProduct } from "@/context/product/ProductContext";
import { useEffect } from "react";

/** The product the URL names. It also becomes the current product. */
export function useRouteProduct(productId: string) {
	const { currentProduct, products, selectProduct, isLoading } = useProduct();
	const routeProduct =
		products.find((product) => product.id === productId) ?? null;
	const activeProduct: ProductResponse | null =
		routeProduct ?? (currentProduct?.id === productId ? currentProduct : null);

	useEffect(() => {
		if (routeProduct && currentProduct?.id !== routeProduct.id) {
			selectProduct(routeProduct);
		}
	}, [routeProduct, currentProduct, selectProduct]);

	return { activeProduct, isProductsLoading: isLoading };
}

export function getWebhookUrl(productId: string, providerType: string): string {
	const baseUrl = import.meta.env.VITE_API_BASE_URL || "";
	return `${baseUrl}/v1/products/${productId}/integrations/webhooks/${providerType}`;
}
