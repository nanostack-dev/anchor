import type {
	Options,
	ProductOrganizationResponse,
	ProductOrganizationSearchRequest,
	SearchProductOrganizationsData,
} from "@/client";
import { OrganizationStatus } from "@/client";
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
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";
import { AnchorDataTable } from "../common/datatable/AnchorDataTable";
import {
	createdAtColumn,
	updatedAtColumn,
} from "../common/datatable/dateColumns";
import { useTableSearch } from "../common/datatable/useTableSearch";
import { OrganizationSuspensionDialog } from "./OrganizationSuspensionDialog";

const columnHelper = createColumnHelper<ProductOrganizationResponse>();

export function OrganizationDatatable() {
	const { currentProduct } = useProduct();
	const [suspensionTarget, setSuspensionTarget] =
		useState<ProductOrganizationResponse | null>(null);

	const table = useTableSearch();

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
				...table.request,
				sort_by: mapSortingToApiField<
					ProductOrganizationSearchRequest["sort_by"]
				>(table.sortedColumn, "created_at"),
				filter: {
					ids: debouncedIds.length > 0 ? debouncedIds : undefined,
				},
			},
		}),
		[currentProduct?.id, table.request, table.sortedColumn, debouncedIds],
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

	const { items = [], total = 0 } = organizationData ?? {};

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: "Name",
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
				header: "Description",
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
				header: "Status",
				cell: (info) => (
					<SuspensionStatus
						status={info.getValue()}
						suspension={info.row.original.suspension}
					/>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("id", {
				header: "ID",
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
			createdAtColumn,
			updatedAtColumn,
			columnHelper.display({
				id: "actions",
				header: "Actions",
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
				{...table.tableProps}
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
					table.resetPage();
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
