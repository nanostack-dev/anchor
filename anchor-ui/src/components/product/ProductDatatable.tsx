import { deleteProduct } from "@/client";
import {
	type Options,
	type ProductResponse,
	type ProductSearchRequest,
	type SearchProductsData,
	SortDirection,
} from "@/client";
import {
	searchProductsOptions,
	searchProductsQueryKey,
} from "@/client/@tanstack/react-query.gen";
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
import {
	keepPreviousData,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import dayjs from "dayjs";
import { useEffect, useMemo, useState } from "react";
import { AnchorDataTable } from "../common/datatable/AnchorDataTable";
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
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const { refreshProducts } = useProduct();
	const [total, setTotal] = useState(0);
	const [pendingDelete, setPendingDelete] = useState<ProductResponse | null>(
		null,
	);

	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 10,
	});
	const [sorting, setSorting] = useState<SortingState>([
		{ id: "created_at", desc: true },
	]);
	const [fullTextSearch, setFullTextSearch] = useState("");
	const debouncedFullTextSearch = useDebounce(fullTextSearch, 300);

	// Faceted name filter state (multi-select)
	const [nameFilter, setNameFilter] = useState<string[]>([]);
	const debouncedName = useDebounce(nameFilter, 100);
	const [searchProductsOptionsParams, setSearchProductsOptionsParams] =
		useState<Options<SearchProductsData>>(() => ({
			body: {
				pagination: {
					limit: pagination.pageSize,
					offset: pagination.pageIndex * pagination.pageSize,
				},
				sort_by: mapSortingToApiField<ProductSearchRequest["sort_by"]>(
					sorting[0]?.id,
					"created_at",
				),
				sort_direction: sorting[0]?.desc
					? SortDirection.DESC
					: SortDirection.ASC,
				full_text_search: debouncedFullTextSearch || undefined,
				filter: {
					names: debouncedName.length > 0 ? debouncedName : undefined,
				},
			},
		}));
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

	const { items = [], total: fetchedTotal = 0 } = productData ?? {};
	useMemo(() => {
		setTotal(fetchedTotal);
	}, [fetchedTotal]);

	// Update search options when pagination, sorting, or filters change
	useEffect(() => {
		setSearchProductsOptionsParams({
			body: {
				pagination: {
					limit: pagination.pageSize,
					offset: pagination.pageIndex * pagination.pageSize,
				},
				sort_by: mapSortingToApiField<ProductSearchRequest["sort_by"]>(
					sorting[0]?.id ?? "created_at",
					"created_at",
				),
				sort_direction: sorting[0]?.desc
					? SortDirection.DESC
					: SortDirection.ASC,
				full_text_search: debouncedFullTextSearch || undefined,
				filter: {
					names: debouncedName.length > 0 ? debouncedName : undefined,
				},
			},
		});
	}, [pagination, sorting, debouncedFullTextSearch, debouncedName]);

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: () => <span>Name</span>,
				cell: (info) => (
					<span className="block min-w-0 max-w-[16rem] whitespace-normal break-words">
						{info.getValue()}
					</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("description", {
				header: () => <span>Description</span>,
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
			columnHelper.accessor("created_at", {
				header: () => <span>Created at</span>,
				cell: (info) => dayjs(info.getValue()).format("D MMMM YYYY H:mm"),
				enableSorting: true,
			}),
			columnHelper.accessor("updated_at", {
				header: () => <span>Updated at</span>,
				cell: (info) => dayjs(info.getValue()).format("D MMMM YYYY H:mm"),
				enableSorting: true,
			}),
			columnHelper.display({
				id: "actions",
				header: () => <span>Actions</span>,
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

	// Build name options from current data
	const nameOptions = useMemo(
		() =>
			Array.from(
				new Set((items as ProductResponse[]).map((item) => item.name)),
			).map((name) => ({ label: name, value: name })),
		[items],
	);

	return (
		<>
			<ProductCreateDialog
				open={createOpen}
				onOpenChange={onCreateOpenChange}
				onCreated={async () => {
					await queryClient.invalidateQueries({
						queryKey: searchProductsQueryKey(searchProductsOptionsParams),
					});
					setPagination((p) => ({ ...p }));
					refreshProducts();
				}}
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
				pagination={pagination}
				onPaginationChange={setPagination}
				sorting={sorting}
				onSortingChange={setSorting}
				fullTextSearch={fullTextSearch}
				onFullTextSearchChange={setFullTextSearch}
				fullTextSearchPlaceHolder="Search products"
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
					setPagination((p) => ({ ...p, pageIndex: 0 }));
					setNameFilter(Array.isArray(filters.name) ? filters.name : []);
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
					onDeleted={async () => {
						setPendingDelete(null);
						await queryClient.invalidateQueries({
							queryKey: searchProductsQueryKey(searchProductsOptionsParams),
						});
						setPagination((p) => ({ ...p }));
						refreshProducts();
					}}
				/>
			) : null}
		</>
	);
}
