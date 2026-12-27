import {
	type Options,
	type ProductUserResponse,
	type ProductUserSearchRequest,
	ProductUserStatus,
	type SearchProductUsersData,
	SortDirection,
	searchProductUsers,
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
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";
import { AnchorDataTable } from "../../common/datatable/AnchorDataTable";
import {
	createdAtColumn,
	updatedAtColumn,
} from "../../common/datatable/dateColumns";
import {
	byTextOrWholeId,
	searchedChoices,
} from "../../common/datatable/filter-choices";
import {
	useChosenValues,
	useRequestedFilter,
} from "../../common/datatable/useRequestedFilter";
import { useTableSearch } from "../../common/datatable/useTableSearch";
import { ProductUserSuspensionDialog } from "./ProductUserSuspensionDialog";

const columnHelper = createColumnHelper<ProductUserResponse>();

export function ProductUserDatatable() {
	const { currentProduct } = useProduct();
	const [suspensionTarget, setSuspensionTarget] =
		useState<ProductUserResponse | null>(null);

	const table = useTableSearch();

	const emails = useChosenValues();
	const ids = useChosenValues();
	const [statusFilter, setStatusFilter] = useState<ProductUserStatus[]>([]);
	const debouncedStatuses = useDebounce(statusFilter, 100);
	const statuses = debouncedStatuses.length > 0 ? debouncedStatuses : undefined;

	const productId = currentProduct?.id ?? "";
	const emailFilter = useRequestedFilter({
		key: "email",
		label: "Email",
		plural: "emails",
		chosen: emails.values,
		serverSearch: "email or name",
		choices: (typed) =>
			searchedChoices(
				{
					scope: {
						_id: "searchProductUsers",
						field: "email",
						productId,
						statuses,
						ids: ids.requested,
					},
					pageSearch: table.request.full_text_search,
					search: (request, signal) =>
						searchProductUsers({
							path: { product_id: productId },
							body: {
								...request,
								sort_by: "email",
								sort_direction: SortDirection.ASC,
								filter: { statuses, ids: ids.requested },
							},
							signal,
							throwOnError: true,
						}),
					toOption: ({ email, name }) => ({
						label: email,
						value: email,
						description: name ?? undefined,
					}),
				},
				typed,
			),
	});
	const idFilter = useRequestedFilter({
		key: "id",
		label: "ID",
		plural: "IDs",
		chosen: ids.values,
		serverSearch: "email, name or whole ID",
		choices: (typed) =>
			searchedChoices(
				{
					scope: {
						_id: "searchProductUsers",
						field: "id",
						productId,
						statuses,
						emails: emails.requested,
					},
					pageSearch: table.request.full_text_search,
					search: ({ pagination, full_text_search }, signal) => {
						const found = byTextOrWholeId(full_text_search);
						return searchProductUsers({
							path: { product_id: productId },
							body: {
								pagination,
								full_text_search: found.full_text_search,
								sort_by: "email",
								sort_direction: SortDirection.ASC,
								filter: { statuses, emails: emails.requested, ids: found.ids },
							},
							signal,
							throwOnError: true,
						});
					},
					toOption: ({ id, email }) => ({
						label: id,
						value: id,
						description: email,
					}),
				},
				typed,
			),
	});

	const searchProductUsersOptionsParams = useMemo<
		Options<SearchProductUsersData>
	>(
		() => ({
			path: {
				product_id: productId,
			},
			body: {
				...table.request,
				sort_by: mapSortingToApiField<ProductUserSearchRequest["sort_by"]>(
					table.sortedColumn,
					"created_at",
				),
				filter: {
					emails: emails.requested,
					statuses,
					ids: ids.requested,
				},
			},
		}),
		[
			productId,
			table.request,
			table.sortedColumn,
			emails.requested,
			statuses,
			ids.requested,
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

	const { items = [], total = 0 } = productUserData ?? {};

	const columns = useMemo(
		() => [
			columnHelper.accessor("email", {
				header: "Email",
				cell: (info) => (
					<span className="whitespace-nowrap text-sm font-medium">
						{info.getValue()}
					</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("name", {
				header: "Name",
				cell: (info) => {
					const name = info.getValue();
					return (
						<span className="text-sm text-fg-muted">{name || "No name"}</span>
					);
				},
				enableSorting: true,
			}),
			columnHelper.accessor("status", {
				header: "Status",
				cell: (info) => (
					<SuspensionStatus
						status={info.getValue()}
						suspension={info.row.original.suspension}
					/>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("id", {
				header: "ID",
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
			createdAtColumn,
			updatedAtColumn,
			columnHelper.display({
				id: "actions",
				header: "Actions",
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

	const statusOptions = useMemo(
		() => [
			{ label: "Active", value: ProductUserStatus.ACTIVE },
			{ label: "Invited", value: ProductUserStatus.INVITED },
			{ label: "Suspended", value: ProductUserStatus.SUSPENDED },
		],
		[],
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
				{...table.tableProps}
				fullTextSearchPlaceHolder="Search users"
				filters={[
					emailFilter,
					{
						key: "status",
						label: "Status",
						type: "select",
						value: statusFilter,
						options: statusOptions,
						placeholder: "Filter by status",
						multi: true,
					},
					idFilter,
				]}
				onFiltersChange={(filters) => {
					table.resetPage();
					emails.choose(filters.email);
					setStatusFilter(
						Array.isArray(filters.status)
							? (filters.status as ProductUserStatus[])
							: [],
					);
					ids.choose(filters.id);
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
