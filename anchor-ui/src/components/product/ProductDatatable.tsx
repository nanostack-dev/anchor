import {
	type Options,
	type ProductResponse,
	type ProductSearchRequest,
	type SearchProductsData,
	SortDirection,
	deleteProduct,
	searchProducts,
} from "@/client";
import { searchProductsOptions } from "@/client/@tanstack/react-query.gen";
import { useProduct } from "@/context/product/ProductContext";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	IconButton,
	Menu,
	MenuItem,
	MenuLinkItem,
	MenuSeparator,
} from "@nanostackorg/design-system";
import {
	DotsThreeIcon,
	PencilSimpleIcon,
	TrashIcon,
} from "@phosphor-icons/react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { AnchorDataTable } from "../common/datatable/AnchorDataTable";
import {
	createdAtColumn,
	updatedAtColumn,
} from "../common/datatable/dateColumns";
import { everyChoice } from "../common/datatable/filter-choices";
import {
	useChosenValues,
	useRequestedFilter,
} from "../common/datatable/useRequestedFilter";
import { useTableSearch } from "../common/datatable/useTableSearch";
import { ProductCreateDialog } from "./ProductCreateDialog";
import { ProductDeleteDialog } from "./ProductDeleteDialog";

const columnHelper = createColumnHelper<ProductResponse>();

interface ProductDatatableProps {
	/** The create dialog's open state; the page owns its "Create product" button. */
	createOpen: boolean;
	onCreateOpenChange: (open: boolean) => void;
}

export function ProductDatatable({
	createOpen,
	onCreateOpenChange,
}: ProductDatatableProps) {
	const navigate = useNavigate();
	const { refreshProducts } = useProduct();
	const [pendingDelete, setPendingDelete] = useState<ProductResponse | null>(
		null,
	);

	const table = useTableSearch();

	const names = useChosenValues();
	const nameFilter = useRequestedFilter({
		key: "name",
		label: "Name",
		plural: "names",
		chosen: names.values,
		choices: () =>
			everyChoice({
				scope: { _id: "searchProducts", field: "name" },
				pageSearch: table.request.full_text_search,
				search: (request, signal) =>
					searchProducts({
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
	const searchProductsOptionsParams = useMemo<Options<SearchProductsData>>(
		() => ({
			body: {
				...table.request,
				sort_by: mapSortingToApiField<ProductSearchRequest["sort_by"]>(
					table.sortedColumn,
					"created_at",
				),
				filter: {
					names: names.requested,
				},
			},
		}),
		[table.request, table.sortedColumn, names.requested],
	);
	const {
		data: productData,
		isLoading,
		isFetching,
		error,
		refetch,
	} = useQuery({
		...searchProductsOptions(searchProductsOptionsParams),
		placeholderData: keepPreviousData,
	});

	const { items = [], total = 0 } = productData ?? {};

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: "Name",
				cell: (info) => (
					<span className="block min-w-0 max-w-[16rem] whitespace-normal break-words">
						{info.getValue()}
					</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("description", {
				header: "Description",
				cell: (info) => {
					const description = info.getValue();
					return (
						<span className="block min-w-0 max-w-[32rem] whitespace-normal break-words text-sm text-fg-muted">
							{description || "No description"}
						</span>
					);
				},
				enableSorting: false,
			}),
			createdAtColumn,
			updatedAtColumn,
			columnHelper.display({
				id: "actions",
				header: "Actions",
				cell: ({ row }) => {
					const product = row.original;
					return (
						<Menu
							align="end"
							trigger={
								<IconButton
									variant="outline"
									icon={<DotsThreeIcon />}
									label={`Actions for ${product.name}`}
								/>
							}
						>
							<MenuLinkItem
								href={`/products/${encodeURIComponent(product.id)}/edit`}
								icon={<PencilSimpleIcon />}
							>
								Edit product
							</MenuLinkItem>
							<MenuSeparator />
							<MenuItem
								tone="critical"
								icon={<TrashIcon />}
								disabled={product.config.protected}
								hint={
									product.config.protected
										? "Turn off protection first"
										: undefined
								}
								onClick={() => setPendingDelete(product)}
							>
								Delete product
							</MenuItem>
						</Menu>
					);
				},
			}),
		],
		[],
	);

	return (
		<>
			<ProductCreateDialog
				open={createOpen}
				onOpenChange={onCreateOpenChange}
				onCreated={() => void refreshProducts()}
			/>
			<AnchorDataTable
				columns={columns}
				data={items}
				onRowClick={(product) => {
					void navigate({
						to: "/products/$productId/edit",
						params: { productId: product.id },
					});
				}}
				loading={isLoading || isFetching}
				resourceName="products"
				empty={{
					description:
						"A product owns its permission catalog, roles, email templates and license schema. Use Create product above to add the first one.",
				}}
				error={error}
				onRetry={() => {
					void refetch();
				}}
				total={total}
				{...table.tableProps}
				fullTextSearchPlaceHolder="Search products"
				filters={[nameFilter]}
				onFiltersChange={(filters) => {
					table.resetPage();
					names.choose(filters.name);
				}}
				getRowId={(row) => row.id}
				getRowLabel={(row) => row.name}
				bulkActions={[
					{
						id: "delete",
						label: "Delete selected",
						description:
							"This permanently deletes the selected products and all associated API keys, users, organizations, and resources.",
						destructive: true,
						removesRows: true,
						run: (row) =>
							deleteProduct({
								path: { product_id: row.id },
								throwOnError: true,
							}),
					},
				]}
				onBulkActionComplete={async () => {
					await refetch({ throwOnError: true });
					refreshProducts();
				}}
			/>
			{pendingDelete ? (
				<ProductDeleteDialog
					product={pendingDelete}
					open
					onOpenChange={(open) => {
						if (!open) setPendingDelete(null);
					}}
					onDeleted={() => {
						setPendingDelete(null);
						void refreshProducts();
					}}
				/>
			) : null}
		</>
	);
}
