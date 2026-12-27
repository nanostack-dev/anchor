import {
	type Options,
	type PlatformInvitationResponse,
	type PlatformInvitationSearchRequest,
	type SearchPlatformInvitationsData,
	SortDirection,
	deletePlatformInvitation,
	searchPlatformInvitations,
} from "@/client";
import {
	searchPlatformInvitationsOptions,
	searchPlatformInvitationsQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { generateInvitationLink } from "@/components/platform/invitationUtils";
import { copyText } from "@/lib/clipboard";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	IconButton,
	Menu,
	MenuItem,
	MenuSeparator,
	useToast,
} from "@nanostackorg/design-system";
import { CopyIcon, DotsThreeIcon, TrashIcon } from "@phosphor-icons/react";
import {
	keepPreviousData,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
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
import { PlatformAddInvitationDialog } from "./PlatformAddInvitationDialog";
import { PlatformDeleteInvitationDialog } from "./PlatformDeleteInvitationDialog";

const columnHelper = createColumnHelper<PlatformInvitationResponse>();

interface PlatformInvitationDatatableProps {
	/** The create dialog's open state; the page owns its "Create invitation" button. */
	createOpen: boolean;
	onCreateOpenChange: (open: boolean) => void;
}

export function PlatformInvitationDatatable({
	createOpen,
	onCreateOpenChange,
}: PlatformInvitationDatatableProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const [pendingDelete, setPendingDelete] =
		useState<PlatformInvitationResponse | null>(null);

	const table = useTableSearch();

	const emails = useChosenValues();
	const emailFilter = useRequestedFilter({
		key: "email",
		label: "Email",
		plural: "emails",
		chosen: emails.values,
		serverSearch: "email",
		choices: (typed) =>
			searchedChoices(
				{
					scope: { _id: "searchPlatformInvitations", field: "email" },
					pageSearch: table.request.full_text_search,
					search: (request, signal) =>
						searchPlatformInvitations({
							body: {
								...request,
								sort_by: "email",
								sort_direction: SortDirection.ASC,
							},
							signal,
							throwOnError: true,
						}),
					toOption: ({ email }) => ({ label: email, value: email }),
				},
				typed,
			),
	});

	const searchParams = useMemo<Options<SearchPlatformInvitationsData>>(
		() => ({
			body: {
				...table.request,
				sort_by: mapSortingToApiField<
					PlatformInvitationSearchRequest["sort_by"]
				>(table.sortedColumn, "created_at"),
				filter: emails.requested ? { emails: emails.requested } : undefined,
			},
		}),
		[table.request, table.sortedColumn, emails.requested],
	);

	const {
		data: invitationData,
		isLoading,
		isFetching,
		error,
		refetch,
	} = useQuery({
		...searchPlatformInvitationsOptions(searchParams),
		placeholderData: keepPreviousData,
	});

	const { items = [], total = 0 } = invitationData ?? {};

	const columns = useMemo(
		() => [
			columnHelper.accessor("email", {
				header: "Email",
				cell: (info) => (
					<span className="whitespace-nowrap">{info.getValue()}</span>
				),
				enableSorting: true,
			}),
			createdAtColumn,
			updatedAtColumn,
			columnHelper.display({
				id: "actions",
				header: "Actions",
				cell: ({ row }) => {
					const invitation = row.original;
					return (
						<Menu
							align="end"
							trigger={
								<IconButton
									variant="outline"
									icon={<DotsThreeIcon />}
									label={`Actions for ${invitation.email}`}
								/>
							}
						>
							<MenuItem
								icon={<CopyIcon />}
								onClick={async () => {
									const link = generateInvitationLink(
										invitation.tenant_id,
										invitation.email,
										invitation.code,
									);
									toast.show(
										(await copyText(link))
											? { tone: "success", title: "Invitation link copied" }
											: {
													tone: "critical",
													title: "The invitation link was not copied",
													description:
														"The browser blocked the clipboard. Allow it for this site and try again.",
												},
									);
								}}
							>
								Copy invitation link
							</MenuItem>
							<MenuSeparator />
							<MenuItem
								tone="critical"
								icon={<TrashIcon />}
								onClick={() => setPendingDelete(invitation)}
							>
								Delete invitation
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
				loading={isLoading || isFetching}
				resourceName="invitations"
				empty={{
					description:
						"An invitation lets a person register as a platform user. Use Create invitation above to add the first one.",
				}}
				error={error}
				onRetry={() => {
					void refetch();
				}}
				total={total}
				{...table.tableProps}
				fullTextSearchPlaceHolder="Search invitations"
				filters={[emailFilter]}
				onFiltersChange={(filters) => {
					table.resetPage();
					emails.choose(filters.email);
				}}
				getRowId={(row) => row.id}
				getRowLabel={(row) => row.email}
				bulkActions={[
					{
						id: "delete",
						label: "Delete selected",
						description: "This permanently deletes the selected invitations.",
						destructive: true,
						removesRows: true,
						run: (row) =>
							deletePlatformInvitation({
								path: { invitation_id: row.id },
								throwOnError: true,
							}),
					},
				]}
				onBulkActionComplete={async () => {
					await refetch({ throwOnError: true });
				}}
			/>
			{pendingDelete ? (
				<PlatformDeleteInvitationDialog
					invitationId={pendingDelete.id}
					open
					onOpenChange={(open) => {
						if (!open) setPendingDelete(null);
					}}
					onDeleted={async () => {
						setPendingDelete(null);
						await queryClient.invalidateQueries({
							queryKey: searchPlatformInvitationsQueryKey(searchParams),
						});
					}}
				/>
			) : null}
			<PlatformAddInvitationDialog
				open={createOpen}
				onOpenChange={onCreateOpenChange}
				onSuccess={async () => {
					await queryClient.invalidateQueries({
						queryKey: searchPlatformInvitationsQueryKey(searchParams),
					});
				}}
			/>
		</>
	);
}
