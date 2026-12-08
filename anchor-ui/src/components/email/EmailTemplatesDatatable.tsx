import { SortDirection, deleteEmailTemplate } from "@/client";
import type {
	EmailTemplateResponse,
	Options,
	SearchEmailTemplatesData,
} from "@/client";
import {
	deleteEmailTemplateMutation,
	searchEmailTemplatesOptions,
} from "@/client/@tanstack/react-query.gen";
import { StatusBadge } from "@/components/common/StatusBadge";
import { AnchorDataTable } from "@/components/common/datatable/AnchorDataTable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	EmptyState,
	IconButton,
	Link,
	Menu,
	MenuItem,
	MenuLinkItem,
	MenuSeparator,
	Text,
} from "@nanostackorg/design-system";
import {
	DotsThreeIcon,
	PencilSimpleIcon,
	TrashIcon,
} from "@phosphor-icons/react";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { createColumnHelper } from "@tanstack/react-table";
import dayjs from "dayjs";
import { useMemo, useState } from "react";

const columnHelper = createColumnHelper<EmailTemplateResponse>();

export function EmailTemplatesDatatable() {
	const { currentProduct } = useProduct();
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const productId = currentProduct?.id ?? "";

	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 20,
	});
	const [sorting, setSorting] = useState<SortingState>([]);

	const queryOptions = useMemo((): Options<SearchEmailTemplatesData> => {
		return {
			path: { product_id: productId },
			body: {
				pagination: {
					limit: pagination.pageSize,
					offset: pagination.pageIndex * pagination.pageSize,
				},
				sort_by: "created_at",
				sort_direction: SortDirection.DESC,
			},
		};
	}, [pagination, productId]);

	const { data, isLoading, isFetching, error, refetch } = useQuery({
		...searchEmailTemplatesOptions(queryOptions),
		placeholderData: keepPreviousData,
		enabled: !!currentProduct,
	});

	function invalidateTemplates() {
		if (!currentProduct) return;

		void queryClient.invalidateQueries({
			predicate: (query) => {
				const key = query.queryKey[0] as
					| { _id?: string; path?: { product_id?: string } }
					| undefined;
				return (
					key?._id === "searchEmailTemplates" &&
					key.path?.product_id === currentProduct.id
				);
			},
		});
	}

	const { mutate: deleteTemplate } = useMutation({
		...deleteEmailTemplateMutation(),
		onSuccess: () => {
			invalidateTemplates();
		},
	});

	const columns = useMemo(
		() => [
			columnHelper.accessor("slug", {
				header: () => <span>Slug</span>,
				cell: (info) => (
					<Text as="span" mono>
						{info.getValue()}
					</Text>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("name", {
				header: () => <span>Name</span>,
				cell: (info) => (
					<Link
						href={ROUTE_PATHS.EMAIL_TEMPLATE_BUILDER.replace(
							"$templateId",
							encodeURIComponent(info.row.original.id),
						)}
					>
						{info.getValue()}
					</Link>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("is_active", {
				header: () => <span>Status</span>,
				cell: (info) => (
					<StatusBadge tone={info.getValue() ? "success" : "neutral"}>
						{info.getValue() ? "Active" : "Inactive"}
					</StatusBadge>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("published_version_id", {
				header: () => <span>Published</span>,
				cell: (info) => (
					<StatusBadge tone={info.getValue() ? "success" : "warning"}>
						{info.getValue() ? "Published" : "Draft"}
					</StatusBadge>
				),
				enableSorting: false,
			}),
			columnHelper.accessor("created_at", {
				header: () => <span>Created</span>,
				cell: (info) => (
					<Text as="span" tone="muted">
						{dayjs(info.getValue()).format("D MMM YYYY")}
					</Text>
				),
				enableSorting: false,
			}),
			columnHelper.display({
				id: "actions",
				header: () => <span>Actions</span>,
				cell: (info) => (
					<Menu
						align="end"
						trigger={
							<IconButton
								variant="outline"
								icon={<DotsThreeIcon />}
								label={`Actions for ${info.row.original.name}`}
							/>
						}
					>
						<MenuLinkItem
							href={ROUTE_PATHS.EMAIL_TEMPLATE_BUILDER.replace(
								"$templateId",
								encodeURIComponent(info.row.original.id),
							)}
							icon={<PencilSimpleIcon />}
						>
							Edit template
						</MenuLinkItem>
						<MenuSeparator />
						<MenuItem
							tone="critical"
							icon={<TrashIcon />}
							onClick={() => {
								if (!currentProduct) return;
								deleteTemplate({
									path: {
										product_id: currentProduct.id,
										email_template_id: info.row.original.id,
									},
								});
							}}
						>
							Delete template
						</MenuItem>
					</Menu>
				),
			}),
		],
		[currentProduct, deleteTemplate],
	);

	if (!currentProduct) {
		return (
			<EmptyState
				title="No product selected"
				description="Pick a product from the top bar to see its email templates."
			/>
		);
	}

	return (
		<AnchorDataTable
			columns={columns}
			data={data?.items ?? []}
			onRowClick={(template) => {
				void navigate({
					to: ROUTE_PATHS.EMAIL_TEMPLATE_BUILDER,
					params: { templateId: template.id },
				});
			}}
			loading={isLoading || isFetching}
			resourceName="templates"
			empty={{
				description:
					"Templates are the transactional emails this product sends, such as invitations and password resets. Create one from the page header to write its subject, body and variables.",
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
			getRowId={(row) => row.id}
			getRowLabel={(row) => row.name}
			selectionScope={productId}
			bulkActions={[
				{
					id: "delete",
					label: "Delete selected",
					description: "This permanently deletes the selected email templates.",
					destructive: true,
					removesRows: true,
					run: (row) =>
						deleteEmailTemplate({
							path: { product_id: productId, email_template_id: row.id },
							throwOnError: true,
						}),
				},
			]}
			onBulkActionComplete={async () => {
				await refetch({ throwOnError: true });
			}}
		/>
	);
}
