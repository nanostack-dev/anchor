import {
	type Options,
	type PlatformUserResponse,
	PlatformUserRole,
	type PlatformUserSearchRequest,
	type SearchPlatformUsersData,
	SortDirection,
	deletePlatformUser,
	searchPlatformUsers,
} from "@/client";
import {
	searchPlatformUsersOptions,
	searchPlatformUsersQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import { IconButton, Menu, MenuItem } from "@nanostackorg/design-system";
import { DotsThreeIcon, TrashIcon } from "@phosphor-icons/react";
import {
	keepPreviousData,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";
import { AnchorDataTable } from "../common/datatable/AnchorDataTable";
import {
	createdAtColumn,
	updatedAtColumn,
} from "../common/datatable/dateColumns";
import { searchedChoices } from "../common/datatable/filter-choices";
import {
	useChosenValues,
	useRequestedFilter,
} from "../common/datatable/useRequestedFilter";
import { useTableSearch } from "../common/datatable/useTableSearch";
import { PlatformDeleteUserDialog } from "./PlatformDeleteUserDialog";

const columnHelper = createColumnHelper<PlatformUserResponse>();

const ROLE_LABELS: Record<PlatformUserRole, string> = {
	[PlatformUserRole.OWNER]: "Owner",
	[PlatformUserRole.ADMIN]: "Admin",
};

/** A platform role as people read it: "Owner", "Admin". */
export const platformRoleLabel = (role: PlatformUserRole) =>
	ROLE_LABELS[role] ?? role;

const ROLE_OPTIONS = Object.values(PlatformUserRole).map((role) => ({
	label: platformRoleLabel(role),
	value: role,
}));

export function PlatformUserDatatable() {
	const queryClient = useQueryClient();
	const [pendingDelete, setPendingDelete] =
		useState<PlatformUserResponse | null>(null);

	const table = useTableSearch();

	const emails = useChosenValues();
	const [roleFilter, setRoleFilter] = useState<PlatformUserRole[]>([]);
	const debouncedRole = useDebounce(roleFilter, 100);
	const requestedRoles = debouncedRole.length > 0 ? debouncedRole : undefined;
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
						_id: "searchPlatformUsers",
						field: "email",
						roles: requestedRoles,
					},
					pageSearch: table.request.full_text_search,
					search: (request, signal) =>
						searchPlatformUsers({
							body: {
								...request,
								sort_by: "email",
								sort_direction: SortDirection.ASC,
								filter: { roles: requestedRoles },
							},
							signal,
							throwOnError: true,
						}),
					toOption: ({ email }) => ({ label: email, value: email }),
				},
				typed,
			),
	});

	const searchParams = useMemo<Options<SearchPlatformUsersData>>(
		() => ({
			body: {
				...table.request,
				sort_by: mapSortingToApiField<PlatformUserSearchRequest["sort_by"]>(
					table.sortedColumn,
					"created_at",
				),
				filter: {
					emails: emails.requested,
					roles: requestedRoles,
				},
			},
		}),
		[table.request, table.sortedColumn, emails.requested, requestedRoles],
	);

	const {
		data: userData,
		isLoading,
		isFetching,
		error,
		refetch,
	} = useQuery({
		...searchPlatformUsersOptions(searchParams),
		placeholderData: keepPreviousData,
	});

	const { items = [], total = 0 } = userData ?? {};

	const columns = useMemo(
		() => [
			columnHelper.accessor("email", {
				header: "Email",
				cell: (info) => (
					<span className="whitespace-nowrap">{info.getValue()}</span>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("role", {
				header: "Role",
				cell: (info) => platformRoleLabel(info.getValue()),
				enableSorting: true,
			}),
			createdAtColumn,
			updatedAtColumn,
			columnHelper.display({
				id: "actions",
				header: "Actions",
				cell: ({ row }) => {
					const user = row.original;
					const isOwner = user.role === PlatformUserRole.OWNER;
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
								tone="critical"
								icon={<TrashIcon />}
								disabled={isOwner}
								hint={isOwner ? "The owner can't be deleted" : undefined}
								onClick={() => setPendingDelete(user)}
							>
								Delete platform user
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
				loading={isLoading || isFetching}
				resourceName="users"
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
						key: "role",
						label: "Role",
						type: "select",
						value: roleFilter,
						options: ROLE_OPTIONS,
						placeholder: "Filter by role",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					table.resetPage();
					emails.choose(filters.email);
					setRoleFilter(
						Array.isArray(filters.role)
							? (filters.role as PlatformUserRole[])
							: [],
					);
				}}
				getRowId={(row) => row.id}
				getRowLabel={(row) => row.email}
				bulkActions={[
					{
						id: "delete",
						label: "Delete selected",
						description:
							"The selected users will lose access to the platform and all resources. This cannot be undone.",
						destructive: true,
						removesRows: true,
						isEligible: (row) => row.role !== PlatformUserRole.OWNER,
						run: (row) =>
							deletePlatformUser({
								path: { platform_user_id: row.id },
								throwOnError: true,
							}),
					},
				]}
				onBulkActionComplete={async () => {
					await refetch({ throwOnError: true });
				}}
			/>
			{pendingDelete ? (
				<PlatformDeleteUserDialog
					userId={pendingDelete.id}
					userEmail={pendingDelete.email}
					open
					onOpenChange={(open) => {
						if (!open) setPendingDelete(null);
					}}
					onDeleted={async () => {
						setPendingDelete(null);
						await queryClient.invalidateQueries({
							queryKey: searchPlatformUsersQueryKey(searchParams),
						});
					}}
				/>
			) : null}
		</>
	);
}
