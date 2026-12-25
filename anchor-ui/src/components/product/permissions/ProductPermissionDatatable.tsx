import type {
	Options,
	ProductPermissionResponse,
	ProductPermissionSearchRequest,
	SearchProductPermissionsData,
} from "@/client";
import { searchProductPermissionsOptions } from "@/client/@tanstack/react-query.gen";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";
import { AnchorDataTable } from "../../common/datatable/AnchorDataTable";
import { createdAtColumn } from "../../common/datatable/dateColumns";
import { useTableSearch } from "../../common/datatable/useTableSearch";

const columnHelper = createColumnHelper<ProductPermissionResponse>();

interface ProductPermissionDatatableProps {
	productId: string;
}

export function ProductPermissionDatatable({
	productId,
}: ProductPermissionDatatableProps) {
	const table = useTableSearch();

	const [nameFilter, setNameFilter] = useState<string[]>([]);
	const debouncedName = useDebounce(nameFilter, 100);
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
					names: debouncedName.length > 0 ? debouncedName : undefined,
				},
			},
		}),
		[table.request, table.sortedColumn, productId, debouncedName],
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

	// Build name options from current data
	const nameOptions = useMemo(
		() =>
			Array.from(
				new Set(
					(items as ProductPermissionResponse[]).map((item) => item.name),
				),
			).map((name) => ({ label: name, value: name })),
		[items],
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
				filters={[
					{
						key: "name",
						label: "Name",
						type: "select",
						value: nameFilter,
						options: nameOptions,
						placeholder: "Filter by name",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					table.resetPage();
					setNameFilter(Array.isArray(filters.name) ? filters.name : []);
				}}
				enableRowSelection={false}
			/>
		</>
	);
}
