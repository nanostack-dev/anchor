import { StatusBadge } from "@/components/common/StatusBadge";
import { Box, Code, Text } from "@nanostackorg/design-system";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useDebounce } from "@uidotdev/usehooks";
import dayjs from "dayjs";
import { useMemo, useState } from "react";

import {
	type Options,
	type OrganizationApiKeyResponse,
	type OrganizationApiKeySearchRequest,
	OrganizationApiKeyStatus,
	type SearchOrganizationApiKeysData,
	SortDirection,
	searchOrganizationApiKeys,
} from "@/client";
import { searchOrganizationApiKeysOptions } from "@/client/@tanstack/react-query.gen";
import { useProduct } from "@/context/product/ProductContext";
import { mapSortingToApiField } from "@/utils/datatable-sorting";
import { AnchorDataTable } from "../../common/datatable/AnchorDataTable";
import { everyChoice } from "../../common/datatable/filter-choices";
import {
	useChosenValues,
	useRequestedFilter,
} from "../../common/datatable/useRequestedFilter";
import { useTableSearch } from "../../common/datatable/useTableSearch";

const columnHelper = createColumnHelper<OrganizationApiKeyResponse>();

type OrganizationApiKeyFilters = {
	name: string[];
	status: OrganizationApiKeyStatus[];
};

interface OrganizationApiKeyDatatableProps {
	organizationId: string;
}

export function OrganizationApiKeyDatatable({
	organizationId,
}: OrganizationApiKeyDatatableProps) {
	const { currentProduct } = useProduct();

	const table = useTableSearch();

	const names = useChosenValues();
	const [statusFilter, setStatusFilter] = useState<OrganizationApiKeyStatus[]>(
		[],
	);
	const debouncedStatusFilter = useDebounce(statusFilter, 100);
	const requestedStatus =
		debouncedStatusFilter.length > 0 ? debouncedStatusFilter : undefined;
	const path = {
		product_id: currentProduct?.id as string,
		organization_id: organizationId,
	};
	const nameFilter = useRequestedFilter({
		key: "name",
		label: "Name",
		plural: "names",
		chosen: names.values,
		choices: () =>
			everyChoice({
				scope: {
					_id: "searchOrganizationApiKeys",
					field: "name",
					path,
					status: requestedStatus,
				},
				pageSearch: table.request.full_text_search,
				search: (request, signal) =>
					searchOrganizationApiKeys({
						path,
						body: {
							...request,
							sort_by: "name",
							sort_direction: SortDirection.ASC,
							filter: { status: requestedStatus },
						},
						signal,
						throwOnError: true,
					}),
				toOption: ({ name }) => ({ label: name, value: name }),
			}),
	});

	const requestBody: OrganizationApiKeySearchRequest = useMemo(
		() => ({
			...table.request,
			sort_by: mapSortingToApiField<OrganizationApiKeySearchRequest["sort_by"]>(
				table.sortedColumn,
				"created_at",
			),
			filter: {
				names: names.requested,
				status: requestedStatus,
			},
		}),
		[table.request, table.sortedColumn, names.requested, requestedStatus],
	);

	const queryOptions: Options<SearchOrganizationApiKeysData> = {
		path,
		body: requestBody,
	};

	const {
		data: apiKeyData,
		isLoading,
		error,
		refetch,
	} = useQuery({
		...searchOrganizationApiKeysOptions(queryOptions),
		placeholderData: keepPreviousData,
		enabled: !!currentProduct?.id && !!organizationId,
	});

	const items = apiKeyData?.items ?? [];
	const total = apiKeyData?.total ?? 0;

	const columns = useMemo(
		() => [
			columnHelper.accessor("name", {
				header: "Name",
				cell: (info) => <Box className="font-medium">{info.getValue()}</Box>,
				enableSorting: true,
			}),
			columnHelper.accessor("description", {
				header: "Description",
				cell: (info) => (
					<Box
						as="span"
						className="block max-w-[260px] truncate text-sm text-fg-muted"
					>
						{info.getValue() || "No description"}
					</Box>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("obfuscated_value", {
				header: "Key",
				cell: (info) => <Code>{info.getValue()}</Code>,
				enableSorting: false,
			}),
			columnHelper.accessor("permissions", {
				header: "Permissions",
				cell: (info) => {
					const permissions = info.getValue();

					if (permissions.length === 0) {
						return (
							<Box as="span" className="text-sm text-fg-muted">
								No permissions
							</Box>
						);
					}

					const visiblePermissions = permissions.slice(0, 2);
					const remainingCount = permissions.length - visiblePermissions.length;

					return (
						<Box as="span">
							<Text as="span" mono size="sm">
								{visiblePermissions
									.map((permission) => permission.permission_name)
									.join(", ")}
							</Text>
							{remainingCount > 0 ? (
								<Text as="span" size="sm" tone="muted">
									{` +${remainingCount} more`}
								</Text>
							) : null}
						</Box>
					);
				},
				enableSorting: false,
			}),
			columnHelper.accessor("status", {
				header: "Status",
				cell: (info) => {
					const status = info.getValue();
					const label =
						status === OrganizationApiKeyStatus.ACTIVE ? "Active" : "Inactive";

					return (
						<StatusBadge
							size="sm"
							tone={
								status === OrganizationApiKeyStatus.ACTIVE
									? "success"
									: "neutral"
							}
						>
							{label}
						</StatusBadge>
					);
				},
				enableSorting: true,
			}),
			columnHelper.accessor("last_used_at", {
				header: "Last used",
				cell: (info) => {
					const value = info.getValue();
					return value ? dayjs(value).format("MMM D, YYYY") : "Never";
				},
				enableSorting: true,
			}),
			columnHelper.accessor("created_at", {
				header: "Created",
				cell: (info) => dayjs(info.getValue()).format("MMM D, YYYY"),
				enableSorting: true,
			}),
		],
		[],
	);

	const statusOptions = useMemo(
		() => [
			{ label: "Active", value: OrganizationApiKeyStatus.ACTIVE },
			{ label: "Inactive", value: OrganizationApiKeyStatus.INACTIVE },
		],
		[],
	);

	return (
		<>
			<AnchorDataTable<OrganizationApiKeyResponse, OrganizationApiKeyFilters>
				columns={columns}
				data={items}
				total={total}
				{...table.tableProps}
				fullTextSearchPlaceHolder="Search organization API keys"
				filters={[
					nameFilter,
					{
						key: "status",
						label: "Status",
						type: "select",
						value: statusFilter,
						options: statusOptions,
						placeholder: "Filter by status",
						multi: true,
					},
				]}
				onFiltersChange={(filters) => {
					table.resetPage();
					names.choose(filters.name);
					setStatusFilter(Array.isArray(filters.status) ? filters.status : []);
				}}
				loading={isLoading}
				resourceName="organization API keys"
				error={error}
				onRetry={() => {
					void refetch();
				}}
				enableRowSelection={false}
			/>
		</>
	);
}
