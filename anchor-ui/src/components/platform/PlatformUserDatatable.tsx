import { deletePlatformUser } from "@/client";
import {
	type Options,
	type PlatformUserResponse,
	PlatformUserRole,
	type PlatformUserSearchRequest,
	type SearchPlatformUsersData,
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

export function PlatformUserDatatable() {
	const queryClient = useQueryClient();
	const [pendingDelete, setPendingDelete] =
		useState<PlatformUserResponse | null>(null);

	const table = useTableSearch();

	const [emailFilter, setEmailFilter] = useState<string[]>([]);
	const debouncedEmail = useDebounce(emailFilter, 100);

	const [roleFilter, setRoleFilter] = useState<PlatformUserRole[]>([]);
	const debouncedRole = useDebounce(roleFilter, 100);

	const searchParams = useMemo<Options<SearchPlatformUsersData>>(
		() => ({
			body: {
				...table.request,
				sort_by: mapSortingToApiField<PlatformUserSearchRequest["sort_by"]>(
					table.sortedColumn,
					"created_at",
				),
				filter: {
					emails: debouncedEmail.length > 0 ? debouncedEmail : undefined,
					roles: debouncedRole.length > 0 ? debouncedRole : undefined,
				},
			},
		}),
		[table.request, table.sortedColumn, debouncedEmail, debouncedRole],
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

	// Build email options from current data
	const emailOptions = useMemo(
		() =>
			Array.from(
				new Set((items as PlatformUserResponse[]).map((item) => item.email)),
			).map((email) => ({ label: email, value: email })),
		[items],
	);

	// Build role options from current data
	const roleOptions = useMemo(
		() =>
			Array.from(
				new Set((items as PlatformUserResponse[]).map((item) => item.role)),
			).map((role) => ({ label: platformRoleLabel(role), value: role })),
		[items],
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
						key: "role",
						label: "Role",
						type: "select",
						value: roleFilter,
						options: roleOptions,
						placeholder: "Filter by role",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					table.resetPage();
					setEmailFilter(Array.isArray(filters.email) ? filters.email : []);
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
