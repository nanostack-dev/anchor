import { SortDirection } from "@/client";
import type {
	EmailSendRecordResponse,
	EmailSendStatus,
	Options,
	SearchEmailSendsData,
} from "@/client";
import { searchEmailSendsOptions } from "@/client/@tanstack/react-query.gen";
import { DateTime } from "@/components/common/DateTime";
import { StatusBadge, type StatusTone } from "@/components/common/StatusBadge";
import { AnchorDataTable } from "@/components/common/datatable/AnchorDataTable";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState, Text } from "@nanostackorg/design-system";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo, useState } from "react";

const columnHelper = createColumnHelper<EmailSendRecordResponse>();

const statusTones: Record<string, StatusTone> = {
	SENT: "success",
	SUPPRESSED: "warning",
	FAILED: "destructive",
	QUEUED: "neutral",
	SENDING: "info",
};

export function EmailSendsDatatable() {
	const { currentProduct } = useProduct();
	const productId = currentProduct?.id ?? "";

	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 20,
	});
	const [sorting, setSorting] = useState<SortingState>([]);
	const [statusFilter, setStatusFilter] = useState<string>("");

	const queryOptions = useMemo((): Options<SearchEmailSendsData> => {
		return {
			path: { product_id: productId },
			body: {
				pagination: {
					limit: pagination.pageSize,
					offset: pagination.pageIndex * pagination.pageSize,
				},
				filter: statusFilter
					? { statuses: [statusFilter as EmailSendStatus] }
					: undefined,
				sort_by: "created_at",
				sort_direction: SortDirection.DESC,
			},
		};
	}, [pagination, productId, statusFilter]);

	const { data, isLoading, error, refetch } = useQuery({
		...searchEmailSendsOptions(queryOptions),
		placeholderData: keepPreviousData,
		enabled: !!currentProduct,
	});

	const statusOptions = useMemo(
		() => [
			{ label: "Sent", value: "SENT" },
			{ label: "Suppressed", value: "SUPPRESSED" },
			{ label: "Failed", value: "FAILED" },
			{ label: "Queued", value: "QUEUED" },
			{ label: "Sending", value: "SENDING" },
		],
		[],
	);

	const columns = useMemo(
		() => [
			columnHelper.accessor("to_address", {
				header: () => <span>To</span>,
				cell: (info) => (
					<span className="whitespace-nowrap">{info.getValue()}</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("subject", {
				header: () => <span>Subject</span>,
				cell: (info) => (
					<Text as="span" tone="muted" title={info.getValue()}>
						{info.getValue()}
					</Text>
				),
				meta: { truncate: true },
				enableSorting: false,
			}),
			columnHelper.accessor("status", {
				header: () => <span>Status</span>,
				cell: (info) => (
					<StatusBadge tone={statusTones[info.getValue()] ?? "neutral"}>
						{info.getValue()}
					</StatusBadge>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("from_address", {
				header: () => <span>From</span>,
				cell: (info) => (
					<span className="whitespace-nowrap text-fg-muted">
						{info.getValue()}
					</span>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("sent_at", {
				header: () => <span>Sent at</span>,
				cell: (info) => {
					const sentAt = info.getValue();
					return (
						<Text as="span" tone="muted">
							{sentAt ? <DateTime value={sentAt} /> : "—"}
						</Text>
					);
				},
				enableSorting: false,
			}),
			columnHelper.accessor("created_at", {
				header: () => <span>Created</span>,
				cell: (info) => (
					<Text as="span" tone="muted">
						<DateTime value={info.getValue()} />
					</Text>
				),
				enableSorting: false,
			}),
		],
		[],
	);

	if (!currentProduct) {
		return (
			<EmptyState
				title="No product selected"
				description="Pick a product from the top bar to see the emails it sent."
			/>
		);
	}

	return (
		<>
			<AnchorDataTable
				columns={columns}
				data={data?.items ?? []}
				loading={isLoading}
				resourceName="sends"
				empty={{
					description:
						"Every email this product sends through SMTP is recorded here with its template, recipient and delivery status.",
				}}
				error={error}
				onRetry={() => {
					void refetch();
				}}
				total={data?.total ?? 0}
				pagination={pagination}
				onPaginationChange={setPagination}
				sorting={sorting}
				onSortingChange={setSorting}
				filters={[
					{
						key: "status",
						label: "Status",
						type: "select",
						value: statusFilter ? [statusFilter] : [],
						options: statusOptions,
						placeholder: "Filter by status",
						multi: false,
					},
				]}
				onFiltersChange={(filters) => {
					setPagination((p) => ({ ...p, pageIndex: 0 }));
					const s = filters.status;
					setStatusFilter(Array.isArray(s) ? (s[0] ?? "") : (s ?? ""));
				}}
				enableRowSelection={false}
			/>
		</>
	);
}
