import type { ProductResponse } from "@/client";
import { getProductQueryKey } from "@/client/@tanstack/react-query.gen";
import { storeSaved } from "@/lib/store-saved";
import type { QueryClient } from "@tanstack/react-query";

/** The answer to a save can carry a new signing secret, which stays out of the cache. */
function withoutSigningSecret(product: ProductResponse): ProductResponse {
	const { events } = product.config;
	if (!events) return product;
	const { signing_secret, ...shown } = events;
	return { ...product, config: { ...product.config, events: shown } };
}

export async function storeSavedProduct(
	queryClient: QueryClient,
	saved: ProductResponse,
) {
	const queryKey = getProductQueryKey({ path: { product_id: saved.id } });
	await storeSaved<ProductResponse>(
		queryClient,
		queryKey,
		withoutSigningSecret(saved),
	);
	void queryClient.invalidateQueries({ queryKey });
}
