import {
	type Options,
	type ProductPermissionResponse,
	type ProductPermissionSearchRequest,
	type SearchProductPermissionsData,
	SortDirection,
	searchProductPermissions,
} from "@/client";
import { searchProductPermissionsOptions } from "@/client/@tanstack/react-query.gen";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo } from "react";
import { AnchorDataTable } from "../../common/datatable/AnchorDataTable";
import { createdAtColumn } from "../../common/datatable/dateColumns";
import { everyChoice } from "../../common/datatable/filter-choices";
import {
	useChosenValues,
	useRequestedFilter,
} from "../../common/datatable/useRequestedFilter";
import { useTableSearch } from "../../common/datatable/useTableSearch";

const columnHelper = createColumnHelper<ProductPermissionResponse>();

interface ProductPermissionDatatableProps {
	productId: string;
}

export function ProductPermissionDatatable({
	productId,
}: ProductPermissionDatatableProps) {
	const table = useTableSearch();

	const names = useChosenValues();
	const nameFilter = useRequestedFilter({
		key: "name",
		label: "Name",
		plural: "names",
		chosen: names.values,
		choices: () =>
			everyChoice({
				scope: { _id: "searchProductPermissions", field: "name", productId },
				pageSearch: table.request.full_text_search,
				search: (request, signal) =>
					searchProductPermissions({
						path: { product_id: productId },
						body: {
							...request,
							sort_by: "name",
							sort_direction: SortDirection.ASC,
						},
						signal,
						throwOnError: true,
					}),
				toOption: ({ name }) => ({ label: name, value: name }),
			}),
	});
	const searchProductPermissionsOptionsParams = useMemo<
		Options<SearchProductPermissionsData>
	>(
		() => ({
			path: {
				product_id: productId,
			},
			body: {
				...table.request,
				sort_by: mapSortingToApiField<
					ProductPermissionSearchRequest["sort_by"]
				>(table.sortedColumn, "created_at"),
				filter: {
					names: names.requested,
				},
			},
		}),
		[table.request, table.sortedColumn, productId, names.requested],
	);
	const {
		data: productPermissionData,
		isLoading,
		error,
		refetch,
	} = useQuery({
		...searchProductPermissionsOptions(searchProductPermissionsOptionsParams),
		placeholderData: keepPreviousData,
	});

	const { items = [], total = 0 } = productPermissionData ?? {};

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: "Name",
				cell: (info) => (
					<span className="font-mono text-sm">{info.getValue()}</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("description", {
				header: "Description",
				cell: (info) => {
					const description = info.getValue();
					return (
						<span className="block min-w-0 max-w-[40rem] whitespace-normal break-words text-sm text-fg-muted">
							{description || "No description"}
						</span>
					);
				},
				enableSorting: false,
			}),
			createdAtColumn,
		],
		[],
	);

	return (
		<>
			<AnchorDataTable
				columns={columns}
				data={items}
				loading={isLoading}
				resourceName="permissions"
				error={error}
				onRetry={() => {
					void refetch();
				}}
				total={total}
				{...table.tableProps}
				fullTextSearchPlaceHolder="Search permissions"
				filters={[nameFilter]}
				onFiltersChange={(filters) => {
					table.resetPage();
					names.choose(filters.name);
				}}
				enableRowSelection={false}
			/>
		</>
	);
}
