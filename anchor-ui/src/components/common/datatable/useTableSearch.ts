import { SortDirection } from "@/client";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";

/**
 * Page, sort and search state of a table that lists the newest rows first.
 * Spread `tableProps` on `AnchorDataTable` and `request` in the search body;
 * `sort_by` stays with the caller because its type belongs to the endpoint.
 */
export function useTableSearch() {
	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 10,
	});
	const [sorting, setSorting] = useState<SortingState>([
		{ id: "created_at", desc: true },
	]);
	const [fullTextSearch, setFullTextSearch] = useState("");
	const debouncedFullTextSearch = useDebounce(fullTextSearch, 300);

	const request = useMemo(
		() => ({
			pagination: {
				limit: pagination.pageSize,
				offset: pagination.pageIndex * pagination.pageSize,
			},
			sort_direction: sorting[0]?.desc ? SortDirection.DESC : SortDirection.ASC,
			full_text_search: debouncedFullTextSearch || undefined,
		}),
		[pagination, sorting, debouncedFullTextSearch],
	);

	return {
		request,
		sortedColumn: sorting[0]?.id,
		resetPage: () => setPagination((p) => ({ ...p, pageIndex: 0 })),
		tableProps: {
			pagination,
			onPaginationChange: setPagination,
			sorting,
			onSortingChange: setSorting,
			fullTextSearch,
			onFullTextSearchChange: setFullTextSearch,
		},
	};
}
