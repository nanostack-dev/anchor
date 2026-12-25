import type { QueryClient } from "@tanstack/react-query";

/** Refreshes every page of the product's template list. */
export function invalidateEmailTemplates(
	queryClient: QueryClient,
	productId: string,
) {
	return queryClient.invalidateQueries({
		queryKey: [
			{ _id: "searchEmailTemplates", path: { product_id: productId } },
		],
	});
}
