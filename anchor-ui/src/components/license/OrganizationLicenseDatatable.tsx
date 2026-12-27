import {
	type LicenseTemplateResponse,
	type OrganizationLicenseSearchRequest,
	OrganizationLicenseSortField,
	type OrganizationLicenseSummaryResponse,
	SortDirection,
	searchOrganizationLicenses,
} from "@/client";
import { searchOrganizationLicensesOptions } from "@/client/@tanstack/react-query.gen";
import { DateTime } from "@/components/common/DateTime";
import { LoadError } from "@/components/common/LoadError";
import { StatusBadge } from "@/components/common/StatusBadge";
import { AnchorDataTable } from "@/components/common/datatable/AnchorDataTable";
import { allLicenseTemplatesOptions } from "@/hooks/useAllLicenseTemplates";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import {
	Box,
	Button,
	ButtonLink,
	EmptyState,
	IconButton,
	Inline,
	Link,
	Menu,
	MenuLinkItem,
	Text,
	useToast,
} from "@nanostackorg/design-system";
import {
	ArrowsLeftRightIcon as ArrowRightLeft,
	DotsThreeIcon,
	EyeIcon as Eye,
	ScrollIcon as ScrollText,
	SlidersHorizontalIcon as SlidersHorizontal,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useLicenseSchemaQuery } from "./use-license-schema";

import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import { useCallback, useMemo, useState } from "react";
import { LicenseMigrationDialog } from "./LicenseMigrationDialog";
import { differsFromItsTemplate } from "./license-migration-format";

const columnHelper = createColumnHelper<OrganizationLicenseSummaryResponse>();

const licenseHref = (summary: OrganizationLicenseSummaryResponse) =>
	ROUTE_PATHS.ORGANIZATION_LICENSE_DETAIL.replace(
		"$organizationId",
		encodeURIComponent(summary.organization_id),
	);

/**
 * The cap Anchor puts on one migration run. Selecting every organization
 * matching a query resolves to explicit identifiers, so the same ceiling
 * applies here and is refused with the same number rather than a truncated set.
 */
const MIGRATION_LIMIT = 500;

/**
 * Stands in for "holds no license" in the tier filter, which otherwise only
 * ever lists real template identifiers. Not a KSUID, so it cannot collide
 * with one.
 */
const UNLICENSED_FILTER_VALUE = "unlicensed";

interface OrganizationLicenseDatatableProps {
	productId: string;
}

/**
 * The product's customer book: every organization and the tier it is on.
 *
 * Paging, search and the tier filter are server-side — the point of the list is
 * to select a cohort out of all of them, so filtering a single fetched page
 * would answer the wrong question.
 */
export function OrganizationLicenseDatatable({
	productId,
}: OrganizationLicenseDatatableProps) {
	const toast = useToast();
	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 20,
	});
	const [sorting, setSorting] = useState<SortingState>([]);
	const [fullTextSearch, setFullTextSearch] = useState("");
	const debouncedSearch = useDebounce(fullTextSearch, 300);
	const [templateFilter, setTemplateFilter] = useState<string[]>([]);
	const [selection, setSelection] = useState<
		OrganizationLicenseSummaryResponse[]
	>([]);
	const [allMatching, setAllMatching] = useState(false);
	const [migrateOpen, setMigrateOpen] = useState(false);
	const [migrationCount, setMigrationCount] = useState(0);
	const [resolvingSelection, setResolvingSelection] = useState(false);

	const schemaQuery = useLicenseSchemaQuery(productId);
	const schema = schemaQuery.data;

	const templatesQuery = useQuery(allLicenseTemplatesOptions(productId));
	const templates = useMemo(
		() => templatesQuery.data?.items ?? [],
		[templatesQuery.data],
	);
	const tiersLoaded = templatesQuery.data !== undefined;
	const templatesById = useMemo(
		() => new Map(templates.map((template) => [template.id, template])),
		[templates],
	);

	const searchBody = useMemo(
		() => ({
			pagination: {
				limit: pagination.pageSize,
				offset: pagination.pageIndex * pagination.pageSize,
			},
			// The table sorts server-side, so the header's state has to reach the
			// route or the arrow moves and the rows do not.
			sort_by: mapSortingToApiField<
				OrganizationLicenseSearchRequest["sort_by"]
			>(sorting[0]?.id, OrganizationLicenseSortField.ORGANIZATION_NAME),
			sort_direction: sorting[0]?.desc ? SortDirection.DESC : SortDirection.ASC,
			full_text_search: debouncedSearch || undefined,
			// "Unlicensed" is not a template, so picking it asks the licensed:false
			// filter for directly rather than trying to fold it into
			// license_template_ids, which names templates only. Combined with a
			// real tier it would ask for both at once — no organization can be
			// both — so it wins alone.
			filter: templateFilter.includes(UNLICENSED_FILTER_VALUE)
				? { licensed: false }
				: templateFilter.length > 0
					? { license_template_ids: templateFilter }
					: undefined,
		}),
		[pagination, sorting, debouncedSearch, templateFilter],
	);

	const licensesQuery = useQuery(
		searchOrganizationLicensesOptions({
			path: { product_id: productId },
			body: searchBody,
		}),
	);
	// Referentially stable: AnchorDataTable's selection effect lists `data` and
	// `onSelectionChange` among its dependencies, so a fresh array or a fresh
	// callback on every render drives it into an update loop.
	const items = useMemo(
		() => licensesQuery.data?.items ?? [],
		[licensesQuery.data],
	);

	const matchingTotal = licensesQuery.data?.total;
	const matchingLabel =
		allMatching && matchingTotal !== undefined
			? `all ${matchingTotal}`
			: "all matching";

	const templateOptions = useMemo(
		() => [
			{ label: "Unlicensed", value: UNLICENSED_FILTER_VALUE },
			...templates.map((template) => ({
				label:
					template.status === "ARCHIVED"
						? `${template.name} (archived)`
						: template.name,
				value: template.id,
			})),
		],
		[templates],
	);

	/**
	 * "All matching query" is the reason this list exists — a cohort is usually
	 * larger than a page. The migration route takes explicit identifiers, so the
	 * whole matching set is fetched once here rather than paged through.
	 */
	const resolveAllMatching = async () => {
		setResolvingSelection(true);
		try {
			const { data, error } = await searchOrganizationLicenses({
				path: { product_id: productId },
				body: {
					...searchBody,
					pagination: { limit: MIGRATION_LIMIT + 1, offset: 0 },
				},
			});
			if (error || !data) {
				toast.show({
					tone: "critical",
					title: "The matching organizations were not read",
					description: "Could not read the organizations matching this query.",
				});
				return;
			}
			if (data.items.length > MIGRATION_LIMIT) {
				toast.show({
					tone: "critical",
					title: "Too many organizations to move at once",
					description: `${data.total} organizations match. At most ${MIGRATION_LIMIT} can move in one run — narrow the search first.`,
				});
				return;
			}
			setSelection(data.items);
			setMigrateOpen(true);
		} finally {
			setResolvingSelection(false);
		}
	};

	// "all-matching" carries no rows, so it is kept as its own state rather
	// than flattened to an empty selection: an operator who ticked every match
	// and one who ticked nothing must not read the same button.
	const handleSelectionChange = useCallback(
		(selected: OrganizationLicenseSummaryResponse[] | "all-matching" | []) => {
			setAllMatching(selected === "all-matching");
			setSelection(selected === "all-matching" ? [] : selected);
		},
		[],
	);

	const columns = useMemo(
		() => [
			columnHelper.accessor("organization_name", {
				header: "Organization",
				cell: (info) => (
					<Text as="span" weight="medium">
						{info.getValue()}
					</Text>
				),
				enableSorting: true,
			}),
			columnHelper.display({
				id: "tier",
				header: "Tier",
				cell: ({ row }) => {
					const template = row.original.license
						? templatesById.get(row.original.license.template_id)
						: undefined;
					if (!row.original.license) {
						return <StatusBadge tone="neutral">No license</StatusBadge>;
					}
					return (
						<Inline gap={2} wrap={false}>
							<Box as="span" className="whitespace-nowrap font-medium">
								{template?.name ??
									(tiersLoaded ? row.original.license.template_id : "—")}
							</Box>
							{template?.status === "ARCHIVED" && (
								<StatusBadge tone="warning">Archived</StatusBadge>
							)}
						</Inline>
					);
				},
			}),
			columnHelper.display({
				id: "differs",
				header: "Template values",
				cell: ({ row }) => {
					if (!row.original.license)
						return (
							<Text as="span" tone="muted">
								—
							</Text>
						);
					const customCount = row.original.license.adjusted_fields?.length ?? 0;
					if (customCount > 0) {
						const label = `${customCount} custom ${customCount === 1 ? "field" : "fields"}`;
						return (
							<Link
								href={licenseHref(row.original)}
								aria-label={`${row.original.organization_name}: ${label}. Open license details`}
							>
								<span className="inline-flex items-center gap-1.5 whitespace-nowrap">
									<SlidersHorizontal aria-hidden className="size-4 shrink-0" />
									{label}
								</span>
							</Link>
						);
					}
					const template = templatesById.get(row.original.license.template_id);
					const differs = differsFromItsTemplate(
						row.original,
						template?.values,
					);
					if (differs === undefined) {
						return (
							<Text as="span" tone="muted">
								—
							</Text>
						);
					}
					return differs ? (
						<Text as="span" tone="muted">
							Differs from template
						</Text>
					) : (
						<Text as="span" tone="muted">
							Matches
						</Text>
					);
				},
			}),
			columnHelper.display({
				id: "instantiated_at",
				header: "On tier since",
				cell: ({ row }) =>
					row.original.license ? (
						<DateTime value={row.original.license.instantiated_at} />
					) : (
						<Text as="span" tone="muted">
							—
						</Text>
					),
			}),
			columnHelper.display({
				id: "actions",
				header: "Actions",
				cell: ({ row }) => (
					<Menu
						align="end"
						trigger={
							<IconButton
								variant="outline"
								icon={<DotsThreeIcon />}
								label={`Actions for ${row.original.organization_name}`}
							/>
						}
					>
						<MenuLinkItem href={licenseHref(row.original)} icon={<Eye />}>
							View license
						</MenuLinkItem>
					</Menu>
				),
			}),
		],
		[templatesById, tiersLoaded],
	);

	if (schemaQuery.failed) {
		return (
			<LoadError
				title="The license schema did not load"
				error={schemaQuery.error}
				onRetry={() => void schemaQuery.refetch()}
			/>
		);
	}

	if (!schemaQuery.isLoading && !schema) {
		return (
			<EmptyState
				icon={<ScrollText />}
				title="No license schema declared yet"
				description="An organization’s license is a copy of a template’s values, and a template is checked against this product’s schema. Declare the schema first."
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
			{templatesQuery.isLoadingError && (
				<LoadError
					title="The tiers did not load"
					error={templatesQuery.error}
					onRetry={() => void templatesQuery.refetch()}
				/>
			)}
			<AnchorDataTable
				columns={columns}
				data={items}
				loading={licensesQuery.isLoading || schemaQuery.isLoading}
				resourceName="organizations"
				empty={{
					description:
						"Organizations appear here once the product creates them, each with the tier its license follows.",
				}}
				error={licensesQuery.error}
				onRetry={() => void licensesQuery.refetch()}
				total={licensesQuery.data?.total ?? 0}
				pagination={pagination}
				onPaginationChange={setPagination}
				sorting={sorting}
				onSortingChange={setSorting}
				fullTextSearch={fullTextSearch}
				onFullTextSearchChange={setFullTextSearch}
				fullTextSearchPlaceHolder="Search organizations"
				filters={[
					{
						key: "template",
						label: "Tier",
						type: "select",
						value: templateFilter,
						options: templateOptions,
						placeholder: "Filter by tier",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					setPagination((p) => ({ ...p, pageIndex: 0 }));
					setTemplateFilter(
						Array.isArray(filters.template) ? filters.template : [],
					);
				}}
				getRowId={(row) => row.organization_id}
				selectionScope={String(migrationCount)}
				onSelectionChange={handleSelectionChange}
			>
				<Button
					leading={<ArrowRightLeft />}
					size="sm"
					disabled={resolvingSelection || !templatesQuery.data || !schema}
					onClick={() => {
						if (selection.length > 0) {
							setMigrateOpen(true);
							return;
						}
						void resolveAllMatching();
					}}
				>
					<Box as="span" className="hidden sm:inline">
						{selection.length > 0
							? `Move ${selection.length} to another tier`
							: `Move ${matchingLabel} to another tier`}
					</Box>
					<Box as="span" className="sm:hidden">
						{selection.length > 0
							? `Move ${selection.length}`
							: `Move ${matchingLabel}`}
					</Box>
				</Button>
			</AnchorDataTable>

			{schema && (
				<LicenseMigrationDialog
					open={migrateOpen}
					onOpenChange={setMigrateOpen}
					productId={productId}
					selection={selection}
					templates={templates as LicenseTemplateResponse[]}
					fields={schema.fields}
					onMigrated={() => {
						setSelection([]);
						setMigrationCount((count) => count + 1);
					}}
				/>
			)}
		</>
	);
}
