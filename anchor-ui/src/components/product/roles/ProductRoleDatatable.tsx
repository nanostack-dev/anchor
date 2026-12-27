import { deleteProductRole } from "@/client";
import type { ProductRoleResponse, ProductRoleSearchRequest } from "@/client";
import { searchProductRolesOptions } from "@/client/@tanstack/react-query.gen";
import { typeName } from "@/components/product/resource-types/resource-type-scope";
import { useNameAndTypeFilters } from "@/components/product/resource-types/useNameAndTypeFilters";
import { copyText } from "@/lib/clipboard";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	IconButton,
	Menu,
	MenuItem,
	MenuLinkItem,
	MenuSeparator,
	useToast,
} from "@nanostackorg/design-system";
import {
	CopyIcon,
	DotsThreeIcon,
	EyeIcon,
	PencilSimpleIcon,
	TrashIcon,
} from "@phosphor-icons/react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo, useRef, useState } from "react";
import { AnchorDataTable } from "../../common/datatable/AnchorDataTable";
import { createdAtColumn } from "../../common/datatable/dateColumns";
import { useTableSearch } from "../../common/datatable/useTableSearch";
import { DeleteProductRoleDialog } from "./DeleteProductRoleDialog";
import { scopedRolesOptions } from "./role-queries";

const columnHelper = createColumnHelper<ProductRoleResponse>();

interface ProductRoleDatatableProps {
	productId: string;
	resourceTypes?: string[];
	onResourceTypesChange?: (slugs: string[]) => void;
}

export function ProductRoleDatatable({
	productId,
	resourceTypes = [],
	onResourceTypesChange,
}: ProductRoleDatatableProps) {
	const navigate = useNavigate();
	const toast = useToast();
	const table = useTableSearch();
	const { types, requestFilter, filters, applyFilters } = useNameAndTypeFilters(
		{
			productId,
			resourceTypes,
			onResourceTypesChange,
			fullTextSearch: table.request.full_text_search,
			everyItemOptions: scopedRolesOptions,
		},
	);
	const typesRef = useRef(types);
	typesRef.current = types;
	const [pendingDelete, setPendingDelete] =
		useState<ProductRoleResponse | null>(null);
	const [deleteOpen, setDeleteOpen] = useState(false);

	const searchOptions = useMemo(
		() => ({
			path: { product_id: productId },
			body: {
				...table.request,
				sort_by: mapSortingToApiField<ProductRoleSearchRequest["sort_by"]>(
					table.sortedColumn,
					"created_at",
				),
				filter: requestFilter,
			},
		}),
		[productId, table.request, table.sortedColumn, requestFilter],
	);
	const {
		data: productRoleData,
		isLoading,
		isFetching,
		error,
		refetch,
	} = useQuery({
		...searchProductRolesOptions(searchOptions),
		placeholderData: keepPreviousData,
	});
	const { items = [], total = 0 } = productRoleData ?? {};

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: "Name",
				cell: (info) => (
					<span className="block min-w-0 max-w-[16rem] whitespace-normal font-medium break-words">
						{info.getValue()}
					</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("resource_type", {
				header: "Resource type",
				cell: (info) => (
					<span className="block max-w-[12rem] whitespace-normal break-words">
						{typeName(typesRef.current, info.getValue())}
					</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor((role) => role.permissions.length, {
				id: "permissions",
				header: "Permissions",
				cell: (info) => (
					<span className="whitespace-nowrap tabular-nums">
						{info.getValue()}
					</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("description", {
				header: "Description",
				cell: (info) => (
					<span className="block max-w-[200px] truncate text-fg-muted text-sm">
						{info.getValue() || "No description"}
					</span>
				),
				enableSorting: false,
			}),
			createdAtColumn,
			columnHelper.display({
				id: "actions",
				header: "Actions",
				cell: ({ row }) => {
					const detail = ROUTE_PATHS.PRODUCT_ROLE_DETAIL.replace(
						"$roleId",
						encodeURIComponent(row.original.id),
					);
					return (
						<Menu
							align="end"
							trigger={
								<IconButton
									variant="outline"
									icon={<DotsThreeIcon />}
									label={`Actions for ${row.original.name}`}
								/>
							}
						>
							<MenuLinkItem href={detail} icon={<EyeIcon />}>
								View role
							</MenuLinkItem>
							<MenuLinkItem
								href={`${detail}?${new URLSearchParams({ edit: "true" }).toString()}`}
								icon={<PencilSimpleIcon />}
							>
								Edit role
							</MenuLinkItem>
							<MenuItem
								icon={<CopyIcon />}
								onClick={async () => {
									toast.show(
										(await copyText(row.original.id))
											? { tone: "success", title: "ID copied" }
											: {
													tone: "critical",
													title: "The ID was not copied",
													description:
														"The browser blocked the clipboard. Allow it for this site and try again.",
												},
									);
								}}
							>
								Copy ID
							</MenuItem>
							<MenuSeparator />
							<MenuItem
								tone="critical"
								icon={<TrashIcon />}
								onClick={() => {
									setPendingDelete(row.original);
									setDeleteOpen(true);
								}}
							>
								Delete role
							</MenuItem>
						</Menu>
					);
				},
			}),
		],
		[toast],
	);

	return (
		<>
			<AnchorDataTable
				columns={columns}
				data={items}
				onRowClick={(role) => {
					void navigate({
						to: ROUTE_PATHS.PRODUCT_ROLE_DETAIL,
						params: { roleId: role.id },
						search: { edit: true },
					});
				}}
				loading={isLoading || isFetching}
				resourceName="roles"
				empty={{
					description:
						"Roles bundle permissions that organization members hold. Use Create role to add the first one.",
				}}
				error={error}
				onRetry={() => {
					void refetch();
				}}
				total={total}
				{...table.tableProps}
				fullTextSearchPlaceHolder="Search roles"
				filters={filters}
				onFiltersChange={(chosen) => {
					table.resetPage();
					applyFilters(chosen);
				}}
				getRowId={(row) => row.id}
				getRowLabel={(row) => row.name}
				selectionScope={productId}
				bulkActions={[
					{
						id: "delete",
						label: "Delete selected",
						description:
							"This permanently deletes the selected roles. Roles currently assigned to users cannot be deleted.",
						destructive: true,
						removesRows: true,
						run: (row) =>
							deleteProductRole({
								path: { product_id: productId, role_id: row.id },
								throwOnError: true,
							}),
					},
				]}
				onBulkActionComplete={async () => {
					await refetch({ throwOnError: true });
				}}
			/>
			{pendingDelete && (
				<DeleteProductRoleDialog
					productId={productId}
					role={pendingDelete}
					open={deleteOpen}
					onOpenChange={setDeleteOpen}
				/>
			)}
		</>
	);
}
