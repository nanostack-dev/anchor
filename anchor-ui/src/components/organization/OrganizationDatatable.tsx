import type {
	Options,
	ProductOrganizationResponse,
	ProductOrganizationSearchRequest,
	SearchProductOrganizationsData,
} from "@/client";
import { OrganizationStatus, SortDirection } from "@/client";
import { searchProductOrganizationsOptions } from "@/client/@tanstack/react-query.gen";
import { SuspensionStatus } from "@/components/suspension/SuspensionStatus";
import { useProduct } from "@/context/product/ProductContext";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	Box,
	CopyButton,
	EmptyState,
	IconButton,
	Menu,
	MenuItem,
	Text,
} from "@nanostackorg/design-system";
import {
	ArrowCounterClockwiseIcon,
	BuildingsIcon,
	DotsThreeIcon,
	ProhibitIcon,
} from "@phosphor-icons/react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useEffect, useMemo, useState } from "react";
import { DateTime } from "../common/DateTime";
import { AnchorDataTable } from "../common/datatable/AnchorDataTable";
import { OrganizationSuspensionDialog } from "./OrganizationSuspensionDialog";

const columnHelper = createColumnHelper<ProductOrganizationResponse>();

export function OrganizationDatatable() {
	const { currentProduct } = useProduct();
	const [total, setTotal] = useState(0);
	const [suspensionTarget, setSuspensionTarget] =
		useState<ProductOrganizationResponse | null>(null);

	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 10,
	});
	const [sorting, setSorting] = useState<SortingState>([
		{ id: "created_at", desc: true },
	]);
	const [fullTextSearch, setFullTextSearch] = useState("");
	const debouncedFullTextSearch = useDebounce(fullTextSearch, 300);

	const [idFilter, setIdFilter] = useState<string[]>([]);
	const debouncedIds = useDebounce(idFilter, 100);

	const searchProductOrganizationsOptionsParams = useMemo<
		Options<SearchProductOrganizationsData>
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
				sort_by: mapSortingToApiField<
					ProductOrganizationSearchRequest["sort_by"]
				>(sorting[0]?.id, "created_at"),
				sort_direction: sorting[0]?.desc
					? SortDirection.DESC
					: SortDirection.ASC,
				full_text_search: debouncedFullTextSearch || undefined,
				filter: {
					ids: debouncedIds.length > 0 ? debouncedIds : undefined,
				},
			},
		}),
		[
			currentProduct?.id,
			pagination,
			sorting,
			debouncedFullTextSearch,
			debouncedIds,
		],
	);

	const {
		data: organizationData,
		isLoading,
		error,
		refetch,
	} = useQuery({
		...searchProductOrganizationsOptions(
			searchProductOrganizationsOptionsParams,
		),
		placeholderData: keepPreviousData,
		enabled: !!currentProduct?.id,
	});

	const { items = [], total: fetchedTotal = 0 } = organizationData ?? {};
	useEffect(() => {
		setTotal(fetchedTotal);
	}, [fetchedTotal]);

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: () => <span>Name</span>,
				cell: (info) => (
					<Box
						as="span"
						className="block min-w-0 max-w-[16rem] whitespace-normal break-words"
					>
						{info.getValue()}
					</Box>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("description", {
				header: () => <span>Description</span>,
				cell: (info) => {
					const description = info.getValue();
					return (
						<Box
							as="span"
							className="block min-w-0 max-w-[20rem] whitespace-normal break-words text-sm text-fg-muted"
						>
							{description || "No description"}
						</Box>
					);
				},
				enableSorting: false,
			}),
			columnHelper.accessor("status", {
				header: () => <span>Status</span>,
				cell: (info) => (
					<SuspensionStatus
						status={info.getValue()}
						suspension={info.row.original.suspension}
					/>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("id", {
				header: () => <span>ID</span>,
				cell: (info) => (
					<Box
						as="span"
						className="inline-flex items-center gap-1 whitespace-nowrap"
					>
						<Text as="span" size="sm" mono tone="muted">
							{info.getValue()}
						</Text>
						<CopyButton
							value={info.getValue()}
							label={`Copy the ID of ${info.row.original.name}`}
							size="sm"
						/>
					</Box>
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
					const organization = row.original;
					const suspended =
						organization.status ===
						OrganizationStatus.ORGANIZATION_STATUS_SUSPENDED;
					return (
						<Menu
							align="end"
							trigger={
								<IconButton
									variant="outline"
									icon={<DotsThreeIcon />}
									label={`Actions for ${organization.name}`}
								/>
							}
						>
							<MenuItem
								tone={suspended ? undefined : "critical"}
								icon={
									suspended ? <ArrowCounterClockwiseIcon /> : <ProhibitIcon />
								}
								onClick={() => setSuspensionTarget(organization)}
							>
								{suspended ? "Reactivate organization" : "Suspend organization"}
							</MenuItem>
						</Menu>
					);
				},
			}),
		],
		[],
	);

	const idOptions = useMemo(
		() =>
			(items as ProductOrganizationResponse[]).map((item) => ({
				label: item.id,
				value: item.id,
			})),
		[items],
	);

	if (!currentProduct) {
		return (
			<EmptyState
				icon={<BuildingsIcon />}
				title="No product selected"
				description="Select a product to view its organizations."
			/>
		);
	}

	return (
		<>
			<AnchorDataTable
				columns={columns}
				data={items}
				loading={isLoading}
				resourceName="organizations"
				empty={{
					description:
						"Organizations are the customers of this product. They appear here once the product creates them through the API.",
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
				fullTextSearchPlaceHolder="Search organizations"
				filters={[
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
					setIdFilter(Array.isArray(filters.id) ? filters.id : []);
				}}
				enableRowSelection={false}
			/>
			{suspensionTarget ? (
				<OrganizationSuspensionDialog
					productId={currentProduct.id}
					organization={suspensionTarget}
					onOpenChange={(open) => {
						if (!open) setSuspensionTarget(null);
					}}
				/>
			) : null}
		</>
	);
}
