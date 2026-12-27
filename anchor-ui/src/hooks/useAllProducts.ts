import { type ProductResponse, SortDirection, searchProducts } from "@/client";
import { queryOptions } from "@tanstack/react-query";

const PRODUCT_PAGE_SIZE = 100;

export const allProductsQueryKey = [
	{ _id: "searchProducts", scope: "all-pages" },
] as const;

/**
 * Every product by name, for the product switcher and the product it keeps. It
 * follows `next_cursor` to the last page, so no product is out of reach. Its key
 * keeps the `searchProducts` id, so invalidating that id refreshes this list
 * together with the table.
 */
export const allProductsOptions = queryOptions({
	queryKey: allProductsQueryKey,
	queryFn: async ({ signal }) => {
		const items: ProductResponse[] = [];
		let cursor: string | undefined;
		do {
			const { data } = await searchProducts({
				body: {
					pagination: { limit: PRODUCT_PAGE_SIZE, cursor },
					sort_by: "name",
					sort_direction: SortDirection.ASC,
				},
				signal,
				throwOnError: true,
			});
			items.push(...data.items);
			cursor = data.next_cursor;
		} while (cursor);
		return { items };
	},
});
