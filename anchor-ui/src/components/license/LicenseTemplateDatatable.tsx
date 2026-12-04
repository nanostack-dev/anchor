import {
	type LicenseTemplateResponse,
	type LicenseTemplateSearchRequest,
	LicenseTemplateStatus,
	SortDirection,
} from "@/client";
import {
	getLicenseSchemaOptions,
	searchLicenseTemplatesOptions,
} from "@/client/@tanstack/react-query.gen";
import { StatusBadge } from "@/components/common/StatusBadge";
import { AnchorDataTable } from "@/components/common/datatable/AnchorDataTable";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	Box,
	ButtonLink,
	EmptyState,
	IconButton,
	Menu,
	MenuLinkItem,
	Text,
} from "@nanostackorg/design-system";
import {
	DotsThreeIcon,
	EyeIcon as Eye,
	LayoutIcon as LayoutTemplate,
	PencilSimpleIcon as PenLine,
} from "@phosphor-icons/react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";
import { DateTime } from "../common/DateTime";

const columnHelper = createColumnHelper<LicenseTemplateResponse>();

const STATUS_OPTIONS = [
	{ label: "Active", value: LicenseTemplateStatus.ACTIVE },
	{ label: "Archived", value: LicenseTemplateStatus.ARCHIVED },
];

interface LicenseTemplateDatatableProps {
	productId: string;
}

/**
 * Lists a product's license templates through the template search: paging by
 * offset for the table's page numbers, and the sort, the name search and the
 * status filter all run on the server so the total stays the filter's own.
 */
export function LicenseTemplateDatatable({
	productId,
}: LicenseTemplateDatatableProps) {
	const navigate = useNavigate();
	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 10,
	});
	const [sorting, setSorting] = useState<SortingState>([]);
	const [fullTextSearch, setFullTextSearch] = useState("");
	const debouncedSearch = useDebounce(fullTextSearch, 300);
	const [statusFilter, setStatusFilter] = useState<string[]>([]);

	const schemaQuery = useQuery({
		...getLicenseSchemaOptions({ path: { product_id: productId } }),
		retry: false,
	});
	const schema = schemaQuery.data;

	const searchBody = useMemo(
		(): LicenseTemplateSearchRequest => ({
			pagination: {
				limit: pagination.pageSize,
				offset: pagination.pageIndex * pagination.pageSize,
			},
			sort_by: mapSortingToApiField<LicenseTemplateSearchRequest["sort_by"]>(
				sorting[0]?.id,
				"name",
			),
			sort_direction: sorting[0]?.desc ? SortDirection.DESC : SortDirection.ASC,
			full_text_search: debouncedSearch || undefined,
			filter:
				statusFilter.length > 0
					? { statuses: statusFilter as LicenseTemplateStatus[] }
					: undefined,
		}),
		[pagination, sorting, debouncedSearch, statusFilter],
	);

	const templatesQuery = useQuery({
		...searchLicenseTemplatesOptions({
			path: { product_id: productId },
			body: searchBody,
		}),
		placeholderData: keepPreviousData,
	});
	const pageItems = templatesQuery.data?.items ?? [];

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: () => <span>Name</span>,
				cell: (info) => (
					<Box
						as="span"
						className="block min-w-0 max-w-[16rem] whitespace-normal break-words font-medium"
					>
						{info.getValue()}
					</Box>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("status", {
				header: () => <span>Status</span>,
				cell: (info) => (
					<StatusBadge
						tone={
							info.getValue() === LicenseTemplateStatus.ACTIVE
								? "success"
								: "neutral"
						}
					>
						{info.getValue()}
					</StatusBadge>
				),
				enableSorting: true,
			}),
			columnHelper.accessor("description", {
				header: () => <span>Description</span>,
				cell: (info) => (
					<Box
						as="span"
						className="block max-w-[220px] truncate text-sm text-fg-muted"
					>
						{info.getValue() || "No description"}
					</Box>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("values", {
				header: () => <span>Values</span>,
				cell: (info) => (
					<Text as="span" tone="muted">
						{Object.keys(info.getValue() ?? {}).length} field
						{Object.keys(info.getValue() ?? {}).length === 1 ? "" : "s"}
					</Text>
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
					const detailHref =
						ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATE_DETAIL.replace(
							"$templateId",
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
							<MenuLinkItem href={detailHref} icon={<Eye />}>
								View template
							</MenuLinkItem>
							{row.original.status === LicenseTemplateStatus.ACTIVE && (
								<MenuLinkItem
									href={`${detailHref}?edit=true`}
									icon={<PenLine />}
								>
									Edit template
								</MenuLinkItem>
							)}
						</Menu>
					);
				},
			}),
		],
		[],
	);

	if (!schemaQuery.isLoading && !schema) {
		return (
			<EmptyState
				icon={<LayoutTemplate />}
				title="No license schema declared yet"
				description="A template is a set of values checked against this product’s license schema. Declare the schema first."
				actions={
					<ButtonLink href={ROUTE_PATHS.PRODUCT_LICENSE_SCHEMA}>
						Go to license schema
					</ButtonLink>
				}
			/>
		);
	}

	return (
		<>
			<AnchorDataTable
				columns={columns}
				data={pageItems}
				onRowClick={(template) => {
					void navigate({
						to: ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATE_DETAIL,
						params: { templateId: template.id },
						search: { edit: true },
					});
				}}
				isRowClickable={(template) =>
					!!schema && template.status === LicenseTemplateStatus.ACTIVE
				}
				loading={templatesQuery.isLoading || schemaQuery.isLoading}
				resourceName="license templates"
				empty={{
					description:
						"A template is a named tier of license values that organizations are instantiated onto. Use Create template to add the first one.",
				}}
				error={templatesQuery.error}
				onRetry={() => void templatesQuery.refetch()}
				total={templatesQuery.data?.total ?? 0}
				pagination={pagination}
				onPaginationChange={setPagination}
				sorting={sorting}
				onSortingChange={setSorting}
				fullTextSearch={fullTextSearch}
				onFullTextSearchChange={setFullTextSearch}
				fullTextSearchPlaceHolder="Search templates"
				filters={[
					{
						key: "status",
						label: "Status",
						type: "select",
						value: statusFilter,
						options: STATUS_OPTIONS,
						placeholder: "Filter by status",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					setPagination((p) => ({ ...p, pageIndex: 0 }));
					setStatusFilter(Array.isArray(filters.status) ? filters.status : []);
				}}
				enableRowSelection={false}
			/>
		</>
	);
}
