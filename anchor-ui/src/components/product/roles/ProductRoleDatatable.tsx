import { deleteProductRole } from "@/client";
import {
	type ProductRoleResponse,
	type ProductRoleSearchRequest,
	SortDirection,
} from "@/client";
import { searchProductRolesOptions } from "@/client/@tanstack/react-query.gen";
import { useScopeTypes } from "@/components/product/resource-types/ResourceTypeSelect";
import { typeName } from "@/components/product/resource-types/resource-type-scope";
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
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useRef, useState } from "react";
import { DateTime } from "../../common/DateTime";
import { AnchorDataTable } from "../../common/datatable/AnchorDataTable";
import { DeleteProductRoleDialog } from "./DeleteProductRoleDialog";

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
	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 10,
	});
	const [sorting, setSorting] = useState<SortingState>([
		{ id: "created_at", desc: true },
	]);
	const [fullTextSearch, setFullTextSearch] = useState("");
	const debouncedFullTextSearch = useDebounce(fullTextSearch, 300);
	const [nameFilter, setNameFilter] = useState<string[]>([]);
	const debouncedName = useDebounce(nameFilter, 100);
	const [localTypes, setLocalTypes] = useState(resourceTypes);
	const typeFilter = onResourceTypesChange ? resourceTypes : localTypes;
	const scopeTypes = useScopeTypes(productId);
	const types = scopeTypes.data ?? [];
	const typesRef = useRef(types);
	typesRef.current = types;
	const [pendingDelete, setPendingDelete] =
		useState<ProductRoleResponse | null>(null);
	const [deleteOpen, setDeleteOpen] = useState(false);

	const searchOptions = useMemo(
		() => ({
			path: { product_id: productId },
			body: {
				pagination: {
					limit: pagination.pageSize,
					offset: pagination.pageIndex * pagination.pageSize,
				},
				sort_by: mapSortingToApiField<ProductRoleSearchRequest["sort_by"]>(
					sorting[0]?.id ?? "created_at",
					"created_at",
				),
				sort_direction: sorting[0]?.desc
					? SortDirection.DESC
					: SortDirection.ASC,
				full_text_search: debouncedFullTextSearch || undefined,
				filter: {
					names: debouncedName.length > 0 ? debouncedName : undefined,
					resource_types: typeFilter.length > 0 ? typeFilter : undefined,
				},
			},
		}),
		[
			productId,
			pagination,
			sorting,
			debouncedFullTextSearch,
			debouncedName,
			typeFilter,
		],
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
				header: () => <span>Name</span>,
				cell: (info) => (
					<span className="block min-w-0 max-w-[16rem] whitespace-normal font-medium break-words">
						{info.getValue()}
					</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("resource_type", {
				header: () => <span>Resource type</span>,
				cell: (info) => (
					<span className="block max-w-[12rem] whitespace-normal break-words">
						{typeName(typesRef.current, info.getValue())}
					</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor((role) => role.permissions.length, {
				id: "permissions",
				header: () => <span>Permissions</span>,
				cell: (info) => (
					<span className="whitespace-nowrap tabular-nums">
						{info.getValue()}
					</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("description", {
				header: () => <span>Description</span>,
				cell: (info) => (
					<span className="block max-w-[200px] truncate text-fg-muted text-sm">
						{info.getValue() || "No description"}
					</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("created_at", {
				header: () => <span>Created at</span>,
				cell: (info) => <DateTime value={info.getValue()} />,
				enableSorting: true,
			}),
			columnHelper.display({
				id: "actions",
				header: () => <span>Actions</span>,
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
								onClick={() => {
									void navigator.clipboard.writeText(row.original.id);
									toast.show({ tone: "success", title: "ID copied" });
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

	const nameOptions = useMemo(
		() =>
			Array.from(new Set(items.map((item) => item.name))).map((name) => ({
				label: name,
				value: name,
			})),
		[items],
	);
	const typeOptions = useMemo(
		() => types.map((type) => ({ label: type.name, value: type.slug })),
		[types],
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
				pagination={pagination}
				onPaginationChange={setPagination}
				sorting={sorting}
				onSortingChange={setSorting}
				fullTextSearch={fullTextSearch}
				onFullTextSearchChange={setFullTextSearch}
				fullTextSearchPlaceHolder="Search roles"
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
					{
						key: "resource_type",
						label: "Resource type",
						type: "select",
						value: typeFilter,
						options: typeOptions,
						placeholder: "Filter by resource type",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					setPagination((p) => ({ ...p, pageIndex: 0 }));
					setNameFilter(Array.isArray(filters.name) ? filters.name : []);
					const slugs = Array.isArray(filters.resource_type)
						? filters.resource_type
						: [];
					if (onResourceTypesChange) onResourceTypesChange(slugs);
					else setLocalTypes(slugs);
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
