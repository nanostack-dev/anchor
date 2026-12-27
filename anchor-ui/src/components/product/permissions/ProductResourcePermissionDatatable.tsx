import { deleteProductResourcePermission } from "@/client";
import type {
	ProductResourcePermissionResponse,
	ProductResourcePermissionSearchRequest,
	ProductRoleResponse,
} from "@/client";
import { searchProductResourcePermissionsOptions } from "@/client/@tanstack/react-query.gen";
import { DeleteProductResourcePermissionDialog } from "@/components/product/permissions/DeleteProductResourcePermissionDialog";
import { typeName } from "@/components/product/resource-types/resource-type-scope";
import { useNameAndTypeFilters } from "@/components/product/resource-types/useNameAndTypeFilters";
import {
	scopedPermissionsOptions,
	useRolesHolding,
} from "@/components/product/roles/role-queries";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	Box,
	IconButton,
	Menu,
	MenuItem,
	MenuLinkItem,
	MenuSeparator,
	Skeleton,
} from "@nanostackorg/design-system";
import {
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

const columnHelper = createColumnHelper<ProductResourcePermissionResponse>();
const LISTED_ROLES = 5;

type Holding =
	| { status: "loading" }
	| { status: "error" }
	| { status: "ready"; roles: Map<string, ProductRoleResponse[]> };

function HoldingRoles({
	holding,
	permission,
}: {
	holding: Holding;
	permission: string;
}) {
	if (holding.status === "loading")
		return (
			<Box className="w-24">
				<Skeleton />
				<Box as="span" className="sr-only">
					Loading roles
				</Box>
			</Box>
		);
	if (holding.status === "error")
		return (
			<Box as="span" className="text-fg-muted text-sm">
				Couldn't load roles
			</Box>
		);
	const roles = holding.roles.get(permission.toLowerCase()) ?? [];
	if (roles.length === 0)
		return (
			<Box as="span" className="text-fg-muted text-sm">
				No roles
			</Box>
		);
	const listed = roles.slice(0, LISTED_ROLES);
	return (
		<Box
			as="ul"
			className="flex max-w-[16rem] flex-wrap items-center gap-x-1 text-sm"
			aria-label={`Roles holding ${permission}: ${roles.map((role) => role.name).join(", ")}`}
		>
			{listed.map((role, index) => (
				<Box as="li" key={role.id} className="flex min-w-0 max-w-full">
					<Box
						as="span"
						className="block max-w-[10rem] truncate"
						title={role.name}
					>
						{role.name}
					</Box>
					{index < listed.length - 1 ? "," : null}
				</Box>
			))}
			{roles.length > LISTED_ROLES && (
				<Box as="li" className="text-fg-muted">
					+{roles.length - LISTED_ROLES} more
				</Box>
			)}
		</Box>
	);
}

interface ProductResourcePermissionDatatableProps {
	productId: string;
	resourceTypes?: string[];
	onResourceTypesChange?: (slugs: string[]) => void;
}

export function ProductResourcePermissionDatatable({
	productId,
	resourceTypes = [],
	onResourceTypesChange,
}: ProductResourcePermissionDatatableProps) {
	const navigate = useNavigate();
	const table = useTableSearch();
	const { types, requestFilter, filters, applyFilters } = useNameAndTypeFilters(
		{
			productId,
			resourceTypes,
			onResourceTypesChange,
			fullTextSearch: table.request.full_text_search,
			everyItemOptions: scopedPermissionsOptions,
		},
	);
	const typesRef = useRef(types);
	typesRef.current = types;
	const [pendingDelete, setPendingDelete] =
		useState<ProductResourcePermissionResponse | null>(null);
	const [deleteOpen, setDeleteOpen] = useState(false);

	const searchOptions = useMemo(
		() => ({
			path: { product_id: productId },
			body: {
				...table.request,
				sort_by: mapSortingToApiField<
					ProductResourcePermissionSearchRequest["sort_by"]
				>(table.sortedColumn, "created_at"),
				filter: requestFilter,
			},
		}),
		[productId, table.request, table.sortedColumn, requestFilter],
	);
	const {
		data: productPermissionData,
		isLoading,
		isFetching,
		error,
		refetch,
	} = useQuery({
		...searchProductResourcePermissionsOptions(searchOptions),
		placeholderData: keepPreviousData,
	});
	const { items = [], total = 0 } = productPermissionData ?? {};
	const pageNames = useMemo(() => items.map((item) => item.name), [items]);
	const rolesQuery = useRolesHolding(productId, pageNames);
	const holding = useMemo<Holding>(
		() =>
			rolesQuery.data
				? { status: "ready", roles: rolesQuery.data }
				: rolesQuery.isError
					? { status: "error" }
					: { status: "loading" },
		[rolesQuery.isError, rolesQuery.data],
	);
	const holdingRef = useRef(holding);
	holdingRef.current = holding;

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: "Name",
				cell: (info) => (
					<Box
						as="span"
						className="block max-w-[16rem] whitespace-normal font-mono text-sm break-words"
					>
						{info.getValue()}
					</Box>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("resource_type", {
				header: "Resource type",
				cell: (info) => (
					<Box
						as="span"
						className="block max-w-[12rem] whitespace-normal break-words"
					>
						{typeName(typesRef.current, info.getValue())}
					</Box>
				),
				enableSorting: false,
			}),
			columnHelper.display({
				id: "roles",
				header: "Roles",
				cell: ({ row }) => (
					<HoldingRoles
						holding={holdingRef.current}
						permission={row.original.name}
					/>
				),
			}),
			columnHelper.accessor("description", {
				header: "Description",
				cell: (info) => (
					<Box
						as="span"
						className="block max-w-[200px] truncate text-fg-muted text-sm"
					>
						{info.getValue() || "No description"}
					</Box>
				),
				enableSorting: false,
			}),
			createdAtColumn,
			columnHelper.display({
				id: "actions",
				header: "Actions",
				cell: ({ row }) => {
					const detail = ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_DETAIL.replace(
						"$permissionName",
						encodeURIComponent(row.original.name),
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
								View permission
							</MenuLinkItem>
							<MenuLinkItem
								href={`${detail}?${new URLSearchParams({ edit: "true" }).toString()}`}
								icon={<PencilSimpleIcon />}
							>
								Edit permission
							</MenuLinkItem>
							<MenuSeparator />
							<MenuItem
								tone="critical"
								icon={<TrashIcon />}
								onClick={() => {
									setPendingDelete(row.original);
									setDeleteOpen(true);
								}}
							>
								Delete permission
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
			<AnchorDataTable
				columns={columns}
				data={items}
				onRowClick={(permission) => {
					void navigate({
						to: ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_DETAIL,
						params: { permissionName: permission.name },
						search: { edit: true },
					});
				}}
				loading={isLoading || isFetching}
				resourceName="resource permissions"
				empty={{
					description:
						"Resource permissions name the actions roles can grant on a resource type. Use Create permission to add the first one.",
				}}
				error={error}
				onRetry={() => {
					void refetch();
				}}
				total={total}
				{...table.tableProps}
				fullTextSearchPlaceHolder="Search permissions"
				filters={filters}
				onFiltersChange={(chosen) => {
					table.resetPage();
					applyFilters(chosen);
				}}
				getRowId={(row) => row.name}
				getRowLabel={(row) => row.name}
				selectionScope={productId}
				bulkActions={[
					{
						id: "delete",
						label: "Delete selected",
						description:
							"Any roles or API keys using the selected permissions will lose them immediately. This cannot be undone.",
						destructive: true,
						removesRows: true,
						run: (row) =>
							deleteProductResourcePermission({
								path: { product_id: productId, permission_name: row.name },
								throwOnError: true,
							}),
					},
				]}
				onBulkActionComplete={async () => {
					await refetch({ throwOnError: true });
				}}
			/>
			{pendingDelete && (
				<DeleteProductResourcePermissionDialog
					productId={productId}
					permission={pendingDelete}
					open={deleteOpen}
					onOpenChange={setDeleteOpen}
				/>
			)}
		</>
	);
}
