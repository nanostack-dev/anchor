import {
	type Options,
	type ProductUserResponse,
	type ProductUserSearchRequest,
	ProductUserStatus,
	type SearchProductUsersData,
	SortDirection,
} from "@/client";
import { searchProductUsersOptions } from "@/client/@tanstack/react-query.gen";
import { SuspensionStatus } from "@/components/suspension/SuspensionStatus";
import { useProduct } from "@/context/product/ProductContext";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	CopyButton,
	EmptyState,
	IconButton,
	Menu,
	MenuItem,
} from "@nanostackorg/design-system";
import {
	ArrowCounterClockwiseIcon,
	DotsThreeIcon,
	ProhibitIcon,
	UsersIcon,
} from "@phosphor-icons/react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useEffect, useMemo, useState } from "react";
import { DateTime } from "../../common/DateTime";
import { AnchorDataTable } from "../../common/datatable/AnchorDataTable";
import { ProductUserSuspensionDialog } from "./ProductUserSuspensionDialog";

const columnHelper = createColumnHelper<ProductUserResponse>();

export function ProductUserDatatable() {
	const { currentProduct } = useProduct();
	const [total, setTotal] = useState(0);
	const [suspensionTarget, setSuspensionTarget] =
		useState<ProductUserResponse | null>(null);

	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 10,
	});
	const [sorting, setSorting] = useState<SortingState>([
		{ id: "created_at", desc: true },
	]);
	const [fullTextSearch, setFullTextSearch] = useState("");
	const debouncedFullTextSearch = useDebounce(fullTextSearch, 300);

	const [emailFilter, setEmailFilter] = useState<string[]>([]);
	const debouncedEmails = useDebounce(emailFilter, 100);

	const [statusFilter, setStatusFilter] = useState<ProductUserStatus[]>([]);
	const debouncedStatuses = useDebounce(statusFilter, 100);

	const [idFilter, setIdFilter] = useState<string[]>([]);
	const debouncedIds = useDebounce(idFilter, 100);

	const searchProductUsersOptionsParams = useMemo<
		Options<SearchProductUsersData>
	>(
		() => ({
			path: {
				product_id: currentProduct?.id ?? "",
			},
			body: {
				pagination: {
					limit: pagination.pageSize,
					offset: pagination.pageIndex * pagination.pageSize,
				},
				sort_by: mapSortingToApiField<ProductUserSearchRequest["sort_by"]>(
					sorting[0]?.id,
					"created_at",
				),
				sort_direction: sorting[0]?.desc
					? SortDirection.DESC
					: SortDirection.ASC,
				full_text_search: debouncedFullTextSearch || undefined,
				filter: {
					emails: debouncedEmails.length > 0 ? debouncedEmails : undefined,
					statuses:
						debouncedStatuses.length > 0 ? debouncedStatuses : undefined,
					ids: debouncedIds.length > 0 ? debouncedIds : undefined,
				},
			},
		}),
		[
			currentProduct?.id,
			pagination,
			sorting,
			debouncedFullTextSearch,
			debouncedEmails,
			debouncedStatuses,
			debouncedIds,
		],
	);

	const {
		data: productUserData,
		isLoading,
		error,
		refetch,
	} = useQuery({
		...searchProductUsersOptions(searchProductUsersOptionsParams),
		placeholderData: keepPreviousData,
		enabled: !!currentProduct?.id,
	});

	const { items = [], total: fetchedTotal = 0 } = productUserData ?? {};
	useEffect(() => {
		setTotal(fetchedTotal);
	}, [fetchedTotal]);

	const columns = useMemo(
		() => [
			columnHelper.accessor("email", {
				header: () => <span>Email</span>,
				cell: (info) => (
					<span className="whitespace-nowrap text-sm font-medium">
						{info.getValue()}
					</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("name", {
				header: () => <span>Name</span>,
				cell: (info) => {
					const name = info.getValue();
					return (
						<span className="text-sm text-fg-muted">{name || "No name"}</span>
					);
				},
				enableSorting: true,
			}),
			columnHelper.accessor("status", {
				header: () => <span>Status</span>,
				cell: (info) => (
					<SuspensionStatus
						status={info.getValue()}
						suspension={info.row.original.suspension}
					/>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("id", {
				header: () => <span>ID</span>,
				cell: (info) => (
					<span className="flex items-center gap-1">
						<span
							className="block max-w-[150px] truncate font-mono text-sm text-fg-muted"
							title={info.getValue()}
						>
							{info.getValue()}
						</span>
						<CopyButton
							value={info.getValue()}
							label={`Copy the ID of ${info.row.original.email}`}
							size="sm"
						/>
					</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("created_at", {
				header: () => <span>Created at</span>,
				cell: (info) => <DateTime value={info.getValue()} />,
				enableSorting: true,
			}),
			columnHelper.accessor("updated_at", {
				header: () => <span>Updated at</span>,
				cell: (info) => <DateTime value={info.getValue()} />,
				enableSorting: true,
			}),
			columnHelper.display({
				id: "actions",
				header: () => <span>Actions</span>,
				cell: ({ row }) => {
					const user = row.original;
					const suspended = user.status === ProductUserStatus.SUSPENDED;
					return (
						<Menu
							align="end"
							trigger={
								<IconButton
									variant="outline"
									icon={<DotsThreeIcon />}
									label={`Actions for ${user.email}`}
								/>
							}
						>
							<MenuItem
								tone={suspended ? undefined : "critical"}
								icon={
									suspended ? <ArrowCounterClockwiseIcon /> : <ProhibitIcon />
								}
								onClick={() => setSuspensionTarget(user)}
							>
								{suspended ? "Reactivate user" : "Suspend user"}
							</MenuItem>
						</Menu>
					);
				},
			}),
		],
		[],
	);

	// Build filter options from current data
	const emailOptions = useMemo(
		() =>
			Array.from(
				new Set((items as ProductUserResponse[]).map((item) => item.email)),
			).map((email) => ({ label: email, value: email })),
		[items],
	);

	const statusOptions = useMemo(
		() => [
			{ label: "Active", value: ProductUserStatus.ACTIVE },
			{ label: "Invited", value: ProductUserStatus.INVITED },
			{ label: "Suspended", value: ProductUserStatus.SUSPENDED },
		],
		[],
	);

	const idOptions = useMemo(
		() =>
			(items as ProductUserResponse[]).map((item) => ({
				label: item.id,
				value: item.id,
			})),
		[items],
	);

	if (!currentProduct) {
		return (
			<EmptyState
				icon={<UsersIcon />}
				title="No product selected"
				description="Please select a product to view its users."
			/>
		);
	}

	return (
		<>
			<AnchorDataTable
				columns={columns}
				data={items}
				loading={isLoading}
				resourceName="users"
				empty={{
					description:
						"People who sign in to this product appear here once your product adds them through the API or Clerk.",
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
				fullTextSearchPlaceHolder="Search users"
				filters={[
					{
						key: "email",
						label: "Email",
						type: "select",
						value: emailFilter,
						options: emailOptions,
						placeholder: "Filter by email",
						multi: true,
					},
					{
						key: "status",
						label: "Status",
						type: "select",
						value: statusFilter,
						options: statusOptions,
						placeholder: "Filter by status",
						multi: true,
					},
					{
						key: "id",
						label: "ID",
						type: "select",
						value: idFilter,
						options: idOptions,
						placeholder: "Filter by ID",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					setPagination((p) => ({ ...p, pageIndex: 0 }));
					setEmailFilter(Array.isArray(filters.email) ? filters.email : []);
					setStatusFilter(
						Array.isArray(filters.status)
							? (filters.status as ProductUserStatus[])
							: [],
					);
					setIdFilter(Array.isArray(filters.id) ? filters.id : []);
				}}
				enableRowSelection={false}
			/>
			{suspensionTarget ? (
				<ProductUserSuspensionDialog
					productId={currentProduct.id}
					user={suspensionTarget}
					onOpenChange={(open) => {
						if (!open) setSuspensionTarget(null);
					}}
				/>
			) : null}
		</>
	);
}
