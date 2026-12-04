import { deletePlatformInvitation } from "@/client";
import type {
	Options,
	PlatformInvitationResponse,
	PlatformInvitationSearchRequest,
	SearchPlatformInvitationsData,
} from "@/client";
import { SortDirection } from "@/client";
import {
	searchPlatformInvitationsOptions,
	searchPlatformInvitationsQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { generateInvitationLink } from "@/components/platform/invitationUtils";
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
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useEffect, useMemo, useState } from "react";
import { DateTime } from "../common/DateTime";
import { AnchorDataTable } from "../common/datatable/AnchorDataTable";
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
	const [total, setTotal] = useState(0);
	const [pendingDelete, setPendingDelete] =
		useState<PlatformInvitationResponse | null>(null);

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
	const debouncedEmail = useDebounce(emailFilter, 100);

	const [searchParams, setSearchParams] = useState<
		Options<SearchPlatformInvitationsData>
	>({
		body: {
			pagination: {
				limit: pagination.pageSize,
				offset: pagination.pageIndex * pagination.pageSize,
			},
			sort_by: mapSortingToApiField<PlatformInvitationSearchRequest["sort_by"]>(
				sorting[0]?.id,
				"created_at",
			),
			sort_direction: sorting[0]?.desc ? SortDirection.DESC : SortDirection.ASC,
			full_text_search: debouncedFullTextSearch || undefined,
			filter:
				debouncedEmail && debouncedEmail.length > 0
					? { emails: debouncedEmail }
					: undefined,
		},
	});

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

	const { items = [], total: fetchedTotal = 0 } = invitationData ?? {};
	useEffect(() => {
		setTotal(fetchedTotal);
	}, [fetchedTotal]);

	// Update search parameters when pagination, sorting, or filters change
	useEffect(() => {
		setSearchParams({
			body: {
				pagination: {
					limit: pagination.pageSize,
					offset: pagination.pageIndex * pagination.pageSize,
				},
				sort_by: mapSortingToApiField<
					PlatformInvitationSearchRequest["sort_by"]
				>(sorting[0]?.id ?? "created_at", "created_at"),
				sort_direction: sorting[0]?.desc
					? SortDirection.DESC
					: SortDirection.ASC,
				full_text_search: debouncedFullTextSearch || undefined,
				filter:
					debouncedEmail && debouncedEmail.length > 0
						? { emails: debouncedEmail }
						: undefined,
			},
		});
	}, [pagination, sorting, debouncedFullTextSearch, debouncedEmail]);

	const columns = useMemo(
		() => [
			columnHelper.accessor("email", {
				header: () => <span>Email</span>,
				cell: (info) => (
					<span className="whitespace-nowrap">{info.getValue()}</span>
				),
				enableSorting: true,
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
								onClick={() => {
									const link = generateInvitationLink(
										invitation.tenant_id,
										invitation.email,
										invitation.code,
									);
									navigator.clipboard.writeText(link).then(
										() =>
											toast.show({
												tone: "success",
												title: "Invitation link copied",
											}),
										() =>
											toast.show({
												tone: "critical",
												title: "The invitation link was not copied",
												description:
													"The browser blocked the clipboard. Try again.",
											}),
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

	// Build email options from current data
	const emailOptions = useMemo(
		() =>
			Array.from(
				new Set(
					(items as PlatformInvitationResponse[]).map((item) => item.email),
				),
			).map((email) => ({ label: email, value: email })),
		[items],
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
				pagination={pagination}
				onPaginationChange={setPagination}
				sorting={sorting}
				onSortingChange={setSorting}
				fullTextSearch={fullTextSearch}
				onFullTextSearchChange={setFullTextSearch}
				fullTextSearchPlaceHolder="Search invitations"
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
				]}
				onFiltersChange={(filters) => {
					setPagination((p) => ({ ...p, pageIndex: 0 }));
					setEmailFilter(Array.isArray(filters.email) ? filters.email : []);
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
						setPagination((p) => ({ ...p }));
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
					setPagination((p) => ({ ...p }));
				}}
			/>
		</>
	);
}
