import { useProduct } from "@/context/product/ProductContext";
import type { ROUTE_PATHS } from "@/routes/routePaths";
import { EmptyState } from "@nanostackorg/design-system";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

interface ProductRedirectProps {
	to:
		| typeof ROUTE_PATHS.PRODUCT_INTEGRATIONS
		| typeof ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK;
	/** Shown when no product is selected. */
	description: string;
}

/** Sends a route without a product to the same page of the current product. */
export function ProductRedirect({ to, description }: ProductRedirectProps) {
	const { currentProduct, isLoading } = useProduct();
	const navigate = useNavigate();
	const productId = currentProduct?.id;
	useEffect(() => {
		if (!isLoading && productId)
			void navigate({ to, params: { productId }, replace: true });
	}, [isLoading, productId, navigate, to]);

	if (isLoading) {
		return <div>Loading...</div>;
	}

	if (!currentProduct) {
		return <EmptyState title="Select a product" description={description} />;
	}

	return null;
}
