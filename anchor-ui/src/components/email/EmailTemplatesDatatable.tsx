import { SortDirection, deleteEmailTemplate } from "@/client";
import type {
	ApiErrorResponse,
	EmailTemplateResponse,
	Options,
	SearchEmailTemplatesData,
} from "@/client";
import {
	createEmailTemplateMutation,
	deleteEmailTemplateMutation,
	searchEmailTemplatesOptions,
} from "@/client/@tanstack/react-query.gen";
import { StatusBadge } from "@/components/common/StatusBadge";
import { AnchorDataTable } from "@/components/common/datatable/AnchorDataTable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	EmptyState,
	Inline,
	Link,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import { PlusIcon } from "@phosphor-icons/react";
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

function getApiErrorMessage(error: unknown, fallback: string): string {
	if (
		typeof error === "object" &&
		error !== null &&
		"errors" in error &&
		Array.isArray((error as ApiErrorResponse).errors)
	) {
		return (error as ApiErrorResponse).errors[0]?.message ?? fallback;
	}

	if (error instanceof Error && error.message) {
		return error.message;
	}

	return fallback;
}

function uniqueSlug() {
	return `template-${Date.now().toString(36)}`;
}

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
	const [createError, setCreateError] = useState<string | null>(null);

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

	const { mutate: createTemplate, isPending: isCreating } = useMutation({
		...createEmailTemplateMutation(),
		onSuccess: (tpl) => {
			invalidateTemplates();
			navigate({
				to: ROUTE_PATHS.EMAIL_TEMPLATE_BUILDER,
				params: { templateId: tpl.id },
			});
		},
		onError: (err) => {
			setCreateError(getApiErrorMessage(err, "Failed to create template"));
		},
	});

	const { mutate: deleteTemplate } = useMutation({
		...deleteEmailTemplateMutation(),
		onSuccess: () => {
			invalidateTemplates();
		},
	});

	function handleNew() {
		if (!currentProduct) return;
		setCreateError(null);
		createTemplate({
			path: { product_id: currentProduct.id },
			body: {
				slug: uniqueSlug(),
				name: "New Template",
				subject: "Your subject here",
				body_html: "<p>Hello,</p><p>Edit this template to get started.</p>",
			},
		});
	}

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
					<StatusBadge tone={info.getValue() ? "info" : "warning"}>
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
					<Button
						variant="soft"
						tone="critical"
						size="sm"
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
						Delete
					</Button>
				),
			}),
		],
		[currentProduct, deleteTemplate],
	);

	if (!currentProduct) {
		return <EmptyState title="Select a product to view email templates" />;
	}

	return (
		<Stack gap={4}>
			{createError ? (
				<Alert tone="critical" title="The template was not created">
					{createError}
				</Alert>
			) : null}
			<Inline justify="end">
				<Button
					variant="solid"
					tone="accent"
					size="sm"
					leading={<PlusIcon />}
					onClick={handleNew}
					loading={isCreating}
				>
					New Template
				</Button>
			</Inline>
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
						description:
							"This permanently deletes the selected email templates.",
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
		</Stack>
	);
}
