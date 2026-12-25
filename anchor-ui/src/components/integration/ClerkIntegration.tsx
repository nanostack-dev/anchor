import {
	type ClerkIntegrationConfig,
	type CreateIntegrationInstanceData,
	type DeleteIntegrationInstanceData,
	type IntegrationAuditLogEntryResponse,
	type IntegrationAuditLogSearchResponse,
	IntegrationAuditLogSeverity,
	type IntegrationInstanceResponse,
	IntegrationProviderType,
	type ListIntegrationInstancesData,
	type Options,
	type ProductResponse,
	SortDirection,
	type UpdateIntegrationInstanceData,
	searchIntegrationAuditLogs,
} from "@/client";
import {
	createIntegrationInstanceMutation,
	deleteIntegrationInstanceMutation,
	listIntegrationInstancesOptions,
	listIntegrationInstancesQueryKey,
	searchIntegrationAuditLogsQueryKey,
	updateIntegrationInstanceMutation,
} from "@/client/@tanstack/react-query.gen";
import {
	zClerkIntegrationConfig,
	zIntegrationInstanceUpdateRequest,
} from "@/client/zod.gen";
import { Page } from "@/components/common/Page";
import { StatusBadge } from "@/components/common/StatusBadge";
import {
	type IntegrationAuditEntry,
	IntegrationDetailPage,
} from "@/components/integration/IntegrationDetailPage";
import { useProduct } from "@/context/product/ProductContext";
import { productIntegrationClerkRoute } from "@/routes/platform/$productId.integration-clerk";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	Card,
	ConfirmDialog,
	CopyButton,
	DescriptionItem,
	DescriptionList,
	EmptyState,
	Field,
	FormSection,
	Inline,
	Input,
	Skeleton,
	Stack,
	Switch,
	Text,
} from "@nanostackorg/design-system";
import { PlugsIcon, TrashIcon } from "@phosphor-icons/react";
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import dayjs from "dayjs";
import { useCallback, useEffect, useMemo, useState } from "react";

interface IntegrationFormState {
	webhookSecret: string;
	apiKey: string;
	enabled: boolean;
}

const AUDIT_PAGE_SIZE = 50;

const EMPTY_FORM: IntegrationFormState = {
	webhookSecret: "",
	apiKey: "",
	enabled: true,
};

function mapAuditSeverity(
	severity: IntegrationAuditLogSeverity,
): IntegrationAuditEntry["severity"] {
	switch (severity) {
		case IntegrationAuditLogSeverity.SUCCESS:
			return "success";
		case IntegrationAuditLogSeverity.WARNING:
			return "warning";
		case IntegrationAuditLogSeverity.ERROR:
			return "error";
		default:
			return "info";
	}
}

function mapAuditEntry(
	entry: IntegrationAuditLogEntryResponse,
): IntegrationAuditEntry {
	const details = Object.entries(entry.metadata ?? {})
		.filter(([key]) => !auditDetailsShownByPage.has(key))
		.map(
			([key, value]) =>
				`${auditDetailLabels[key] ?? sentenceCase(key)}: ${auditDetailValue(value)}`,
		);
	return {
		id: entry.id,
		title: sentenceCase(entry.action),
		description: [entry.message, ...details].join(" · "),
		timestamp: entry.created_at,
		severity: mapAuditSeverity(entry.severity),
	};
}

const auditDetailsShownByPage = new Set(["product_id", "provider_type"]);

const auditDetailLabels: Record<string, string> = {
	external_id: "Clerk user",
	external_event_id: "Clerk event",
	user_id: "Anchor user",
	holder_user_id: "Held by user",
	event_id: "Event",
};

function auditDetailValue(value: unknown): string {
	const text = String(value);
	return /^[A-Z][A-Z0-9_]*$/.test(text) ? sentenceCase(text) : text;
}

function sentenceCase(action: string): string {
	const words = action.replaceAll("_", " ").toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

function getWebhookUrl(productId: string, providerType: string): string {
	const baseUrl = import.meta.env.VITE_API_BASE_URL || "";
	return `${baseUrl}/v1/products/${productId}/integrations/webhooks/${providerType}`;
}

export default function ClerkIntegrationPage() {
	const { productId } = productIntegrationClerkRoute.useParams();
	const {
		currentProduct,
		products,
		selectProduct,
		isLoading: isProductsLoading,
	} = useProduct();
	const queryClient = useQueryClient();

	const routeProduct = useMemo(
		() => products.find((product) => product.id === productId) ?? null,
		[products, productId],
	);

	const activeProduct: ProductResponse | null =
		routeProduct ?? (currentProduct?.id === productId ? currentProduct : null);

	useEffect(() => {
		if (routeProduct && currentProduct?.id !== routeProduct.id) {
			selectProduct(routeProduct);
		}
	}, [routeProduct, currentProduct, selectProduct]);

	const [form, setForm] = useState<IntegrationFormState>(EMPTY_FORM);
	const [formErrors, setFormErrors] = useState<
		Partial<Record<keyof IntegrationFormState, string>>
	>({});

	const listQueryOptions: Options<ListIntegrationInstancesData> = {
		path: { product_id: productId },
	};

	const { data: listData, isLoading } = useQuery({
		...listIntegrationInstancesOptions(listQueryOptions),
		enabled: !!productId,
	});

	const clerkInstance: IntegrationInstanceResponse | null = useMemo(() => {
		return (
			(listData?.items ?? []).find(
				(item) => item.provider_type === IntegrationProviderType.CLERK,
			) ?? null
		);
	}, [listData]);

	const auditQueryKey = searchIntegrationAuditLogsQueryKey({
		path: {
			product_id: productId,
			integration_instance_id: clerkInstance?.id ?? "",
		},
		body: {
			pagination: { limit: AUDIT_PAGE_SIZE },
			sort_by: "created_at",
			sort_direction: SortDirection.DESC,
		},
	});

	const {
		data: auditData,
		isLoading: isAuditLoading,
		error: auditError,
		hasNextPage: hasOlderAudit,
		fetchNextPage: fetchOlderAudit,
		isFetchingNextPage: isFetchingOlderAudit,
		isFetchNextPageError: isOlderAuditError,
	} = useInfiniteQuery({
		queryKey: auditQueryKey,
		initialPageParam: undefined as string | undefined,
		getNextPageParam: (
			lastPage: IntegrationAuditLogSearchResponse,
		): string | undefined => lastPage.next_cursor,
		queryFn: async ({ pageParam, signal }) => {
			const { data } = await searchIntegrationAuditLogs({
				path: {
					product_id: productId,
					integration_instance_id: clerkInstance?.id ?? "",
				},
				body: {
					pagination: { limit: AUDIT_PAGE_SIZE, cursor: pageParam },
					sort_by: "created_at",
					sort_direction: SortDirection.DESC,
				},
				signal,
				throwOnError: true,
			});
			return data;
		},
		enabled: Boolean(clerkInstance),
	});

	useEffect(() => {
		if (!clerkInstance) {
			setForm(EMPTY_FORM);
			setFormErrors({});
			return;
		}

		setForm({
			webhookSecret: "",
			apiKey: "",
			enabled: clerkInstance.is_enabled,
		});
		setFormErrors({});
	}, [clerkInstance]);

	const isDirty = useMemo(() => {
		if (!clerkInstance) {
			return false;
		}

		return (
			form.enabled !== clerkInstance.is_enabled ||
			form.webhookSecret.trim().length > 0 ||
			form.apiKey.trim().length > 0
		);
	}, [clerkInstance, form]);

	const invalidateList = () => {
		queryClient.invalidateQueries({
			queryKey: listIntegrationInstancesQueryKey(listQueryOptions),
		});
		if (clerkInstance) {
			queryClient.invalidateQueries({
				queryKey: auditQueryKey,
			});
		}
	};

	const createMutation = useMutation({
		...createIntegrationInstanceMutation(),
		onSuccess: () => {
			invalidateList();
		},
	});

	const updateMutation = useMutation({
		...updateIntegrationInstanceMutation(),
		onSuccess: () => {
			invalidateList();
		},
	});

	const deleteMutation = useMutation({
		...deleteIntegrationInstanceMutation(),
		onSuccess: () => {
			invalidateList();
			setForm(EMPTY_FORM);
		},
	});

	const isMutating =
		createMutation.isPending ||
		updateMutation.isPending ||
		deleteMutation.isPending;

	const handleCreate = () => {
		if (!productId) return;
		const createOptions: Options<CreateIntegrationInstanceData> = {
			path: { product_id: productId },
			body: { provider_type: IntegrationProviderType.CLERK },
		};
		createMutation.mutate(createOptions);
	};

	const handleSave = () => {
		if (!productId || !clerkInstance) return;

		setFormErrors({});

		const nextConfig: ClerkIntegrationConfig = {};
		const trimmedApiKey = form.apiKey.trim();
		const webhookSecret = form.webhookSecret.trim();

		if (trimmedApiKey.length > 0) {
			nextConfig.api_key = trimmedApiKey;
		}

		if (Object.keys(nextConfig).length > 0) {
			const parsedConfig = zClerkIntegrationConfig.safeParse(nextConfig);
			if (!parsedConfig.success) {
				setFormErrors((prev) => ({
					...prev,
					apiKey:
						parsedConfig.error.issues[0]?.message ??
						"Invalid Clerk configuration.",
				}));
				return;
			}
		}

		const updateBody: UpdateIntegrationInstanceData["body"] = {
			is_enabled: form.enabled,
			...(Object.keys(nextConfig).length > 0 ? { config: nextConfig } : {}),
			...(webhookSecret.length > 0 ? { webhook_secret: webhookSecret } : {}),
		};

		const parsedUpdate =
			zIntegrationInstanceUpdateRequest.safeParse(updateBody);
		if (!parsedUpdate.success) {
			const nextErrors: Partial<Record<keyof IntegrationFormState, string>> =
				{};
			for (const issue of parsedUpdate.error.issues) {
				const field = issue.path[0];
				if (field === "webhook_secret" && !nextErrors.webhookSecret) {
					nextErrors.webhookSecret = issue.message;
				}
				if (field === "is_enabled" && !nextErrors.enabled) {
					nextErrors.enabled = issue.message;
				}
				if (field === "config" && !nextErrors.apiKey) {
					nextErrors.apiKey = issue.message;
				}
			}
			setFormErrors(nextErrors);
			return;
		}

		const updateOptions: Options<UpdateIntegrationInstanceData> = {
			path: {
				product_id: productId,
				integration_instance_id: clerkInstance.id,
			},
			body: updateBody,
		};
		updateMutation.mutate(updateOptions);
	};

	const handleReset = useCallback(() => {
		if (!clerkInstance) {
			return;
		}

		setForm({
			webhookSecret: "",
			apiKey: "",
			enabled: clerkInstance.is_enabled,
		});
		setFormErrors({});
	}, [clerkInstance]);

	const handleDelete = () => {
		if (!productId || !clerkInstance) return;
		const deleteOptions: Options<DeleteIntegrationInstanceData> = {
			path: {
				product_id: productId,
				integration_instance_id: clerkInstance.id,
			},
		};
		deleteMutation.mutate(deleteOptions);
	};

	const auditEntries: IntegrationAuditEntry[] = useMemo(() => {
		return (auditData?.pages ?? [])
			.flatMap((page) => page.items)
			.map(mapAuditEntry);
	}, [auditData]);

	if (!activeProduct && !isProductsLoading) {
		return (
			<Page
				title="Clerk authentication"
				description="Sync a product's users from Clerk identity events."
			>
				<EmptyState
					title="Product not found"
					description="The product does not exist or you no longer have access to it."
				/>
			</Page>
		);
	}

	const webhookUrl = clerkInstance
		? getWebhookUrl(clerkInstance.product_id, clerkInstance.provider_type)
		: "";

	return (
		<IntegrationDetailPage
			breadcrumb={[
				{
					label: "Integrations",
					href: ROUTE_PATHS.PRODUCT_INTEGRATIONS.replace(
						"$productId",
						productId,
					),
				},
				{ label: "Clerk authentication" },
			]}
			title="Clerk authentication"
			description="Keep this product's users in step with your Clerk users."
			summary={[
				{
					label: "Connection",
					value: clerkInstance
						? clerkInstance.is_enabled
							? "Live"
							: "Paused"
						: "Not configured",
				},
				{
					label: "Webhook",
					value: clerkInstance ? "Ready" : "Not set",
				},
				{
					label: "Activity",
					value: auditData?.pages[0]?.total ?? 0,
				},
				{
					label: "Last updated",
					value: clerkInstance
						? dayjs(clerkInstance.updated_at).format("D MMMM YYYY H:mm")
						: "Never",
				},
			]}
			auditEntries={auditEntries}
			auditIsLoading={Boolean(clerkInstance) && isAuditLoading}
			auditErrorMessage={
				auditError && !auditData ? "Reload the page to try again." : null
			}
			auditTitle="Integration audit"
			onLoadMoreAudit={hasOlderAudit ? () => void fetchOlderAudit() : undefined}
			auditIsLoadingMore={isFetchingOlderAudit}
			auditLoadMoreErrorMessage={
				isOlderAuditError ? "Couldn’t load older activity. Try again." : null
			}
			auditTotal={auditData?.pages[0]?.total}
		>
			{clerkInstance?.last_error ? (
				<Alert tone="critical" title="Clerk reported a recent failure">
					{clerkInstance.last_error}
				</Alert>
			) : null}

			{isLoading ? (
				<Card aria-busy="true">
					<Stack gap={4}>
						<Skeleton height="lg" />
						<Skeleton height="lg" />
						<Skeleton height="lg" />
					</Stack>
				</Card>
			) : null}

			{!isLoading && !clerkInstance ? (
				<Card>
					<EmptyState
						icon={<PlugsIcon />}
						headingLevel={2}
						title="No Clerk instance configured"
						description="Anchor creates, updates and deletes this product's users as Clerk reports changes."
						actions={
							<Button
								variant="solid"
								tone="accent"
								onClick={handleCreate}
								loading={createMutation.isPending}
							>
								Create Clerk instance
							</Button>
						}
					/>
					{createMutation.isError ? (
						<Text size="xs" tone="critical" role="alert">
							Failed to create instance. It may already exist.
						</Text>
					) : null}
				</Card>
			) : null}

			{clerkInstance ? (
				<>
					<Card
						title="Instance details"
						headingLevel={2}
						description="Where Clerk sends its events, and whether syncing is on."
					>
						<DescriptionList layout="inline">
							<DescriptionItem term="Connection">
								<StatusBadge tone={form.enabled ? "success" : "neutral"}>
									{form.enabled ? "Live" : "Paused"}
								</StatusBadge>
							</DescriptionItem>
							<DescriptionItem term="Instance ID">
								<Inline gap={1} wrap={false}>
									<Text size="sm" mono truncate>
										{clerkInstance.id}
									</Text>
									<CopyButton
										value={clerkInstance.id}
										label="Copy Clerk instance ID"
										size="sm"
									/>
								</Inline>
							</DescriptionItem>
							<DescriptionItem term="Webhook URL">
								<Inline gap={1} wrap={false}>
									<Text size="sm" mono truncate>
										{webhookUrl}
									</Text>
									<CopyButton
										label="Copy webhook URL"
										size="sm"
										value={webhookUrl}
									/>
								</Inline>
							</DescriptionItem>
						</DescriptionList>
					</Card>

					<FormSection
						title="Configuration"
						description="Saved secrets are never shown again."
						footer={
							<>
								<Button
									variant="ghost"
									onClick={handleReset}
									disabled={isMutating || !isDirty}
								>
									Reset
								</Button>
								<Button
									variant="solid"
									tone="accent"
									onClick={handleSave}
									disabled={!isDirty}
									loading={isMutating}
								>
									Update configuration
								</Button>
							</>
						}
					>
						<Field label="Enabled">
							<Switch
								description="Turn off to stop syncing Clerk events and keep these settings."
								checked={form.enabled}
								onCheckedChange={(checked) =>
									setForm((prev) => ({ ...prev, enabled: checked }))
								}
							/>
						</Field>

						<Field
							label="Webhook secret"
							description={`From Clerk dashboard webhook settings.${
								clerkInstance.webhook_secret_obfuscated
									? ` Current secret: ${clerkInstance.webhook_secret_obfuscated}.`
									: ""
							} Leave blank to keep unchanged.`}
							error={formErrors.webhookSecret}
						>
							<Input
								type="password"
								autoComplete="off"
								mono
								placeholder="whsec_..."
								value={form.webhookSecret}
								onChange={(event) =>
									setForm((prev) => ({
										...prev,
										webhookSecret: event.target.value,
									}))
								}
							/>
						</Field>

						<Field
							label="Clerk API key"
							optional
							description="Lets Anchor read your Clerk users to catch up on events it missed."
							error={formErrors.apiKey}
						>
							<Input
								type="password"
								autoComplete="off"
								mono
								placeholder="sk_live_..."
								value={form.apiKey}
								onChange={(event) =>
									setForm((prev) => ({
										...prev,
										apiKey: event.target.value,
									}))
								}
							/>
						</Field>

						{updateMutation.isError ? (
							<Alert
								tone="critical"
								live="assertive"
								title="The Clerk settings were not saved"
							>
								Check the settings and try again.
							</Alert>
						) : null}
					</FormSection>

					<Card
						title="Danger zone"
						headingLevel={2}
						description="Delete this integration. Anchor stops syncing users from Clerk."
					>
						<ConfirmDialog
							trigger={
								<Button
									variant="outline"
									tone="critical"
									leading={<TrashIcon />}
									loading={deleteMutation.isPending}
								>
									Delete instance
								</Button>
							}
							title="Delete Clerk integration instance?"
							description="This removes the Clerk settings. Anchor ignores Clerk events from then on."
							confirmLabel="Delete instance"
							tone="critical"
							onConfirm={handleDelete}
						/>
					</Card>
				</>
			) : null}
		</IntegrationDetailPage>
	);
}
