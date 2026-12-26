import {
	type CreateIntegrationInstanceData,
	type IntegrationInstanceResponse,
	IntegrationInstanceStatus,
	IntegrationProviderType,
	type ListIntegrationInstancesData,
	type Options,
} from "@/client";
import {
	createIntegrationInstanceMutation,
	listIntegrationInstancesOptions,
	listIntegrationInstancesQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { LoadError } from "@/components/common/LoadError";
import { Page } from "@/components/common/Page";
import { StatusBadge, type StatusTone } from "@/components/common/StatusBadge";
import { ProductNotFound } from "@/components/product/ProductNotFound";
import { productIntegrationsRoute } from "@/routes/platform/$productId.integrations";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	ButtonLink,
	Card,
	CopyButton,
	DescriptionItem,
	DescriptionList,
	Grid,
	Inline,
	Skeleton,
	Stack,
	Stat,
	Text,
} from "@nanostackorg/design-system";
import { PlugIcon } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { getWebhookUrl, useRouteProduct } from "./integrationProduct";

function getLiveState(instance: IntegrationInstanceResponse | null): {
	label: string;
	tone: StatusTone;
} {
	if (!instance) {
		return {
			label: "Not configured",
			tone: "neutral",
		};
	}

	if (!instance.is_enabled) {
		return {
			label: "Disabled",
			tone: "neutral",
		};
	}

	switch (instance.status) {
		case IntegrationInstanceStatus.ACTIVE:
			return {
				label: "Live",
				tone: "success",
			};
		case IntegrationInstanceStatus.ERROR:
			return {
				label: "Needs attention",
				tone: "destructive",
			};
		case IntegrationInstanceStatus.CONFIGURING:
			return {
				label: "Configuring",
				tone: "warning",
			};
		default:
			return {
				label: "Paused",
				tone: "warning",
			};
	}
}

export default function PlatformIntegrationsPage() {
	const { productId } = productIntegrationsRoute.useParams();
	const { activeProduct, isProductsLoading } = useRouteProduct(productId);
	const queryClient = useQueryClient();
	const navigate = useNavigate();

	const listQueryOptions: Options<ListIntegrationInstancesData> = {
		path: { product_id: productId },
	};

	const {
		data: listData,
		isLoading,
		isLoadingError,
		error: listError,
		refetch,
	} = useQuery({
		...listIntegrationInstancesOptions(listQueryOptions),
		enabled: !!productId,
	});

	const instances: IntegrationInstanceResponse[] = listData?.items ?? [];
	const clerkInstance =
		instances.find(
			(item) => item.provider_type === IntegrationProviderType.CLERK,
		) ?? null;
	const smtpInstance =
		instances.find(
			(item) => item.provider_type === IntegrationProviderType.SMTP,
		) ?? null;
	const configuredCount = [clerkInstance, smtpInstance].filter(Boolean).length;
	const liveCount = [clerkInstance, smtpInstance].filter(
		(i) => i?.is_enabled && i?.status === IntegrationInstanceStatus.ACTIVE,
	).length;
	const clerkState = getLiveState(clerkInstance);
	const smtpState = getLiveState(smtpInstance);

	const createMutation = useMutation({
		...createIntegrationInstanceMutation(),
		onSuccess: () => {
			queryClient.invalidateQueries({
				queryKey: listIntegrationInstancesQueryKey(listQueryOptions),
			});
		},
	});

	const handleConnectClerk = () => {
		if (!productId) return;
		const createOptions: Options<CreateIntegrationInstanceData> = {
			path: { product_id: productId },
			body: { provider_type: IntegrationProviderType.CLERK },
		};
		createMutation.mutate(createOptions, {
			onSuccess: () => {
				navigate({
					to: ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK,
					params: { productId },
				});
			},
		});
	};

	if (!activeProduct && !isProductsLoading) {
		return (
			<Page
				title="Integrations"
				description="Connect identity and email providers to a product."
			>
				<ProductNotFound />
			</Page>
		);
	}

	const description = `Provider connections for ${activeProduct?.name ?? productId}. Open a provider to configure it and follow its activity.`;

	if (isLoadingError) {
		return (
			<Page title="Integrations" description={description}>
				<LoadError
					title="The integrations did not load"
					error={listError}
					onRetry={() => void refetch()}
				/>
			</Page>
		);
	}

	const clerkHref = ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK.replace(
		"$productId",
		productId,
	);
	const smtpHref = ROUTE_PATHS.PRODUCT_INTEGRATION_SMTP.replace(
		"$productId",
		productId,
	);

	const loadingStatus = (
		<Stack gap={2} aria-busy="true">
			<Skeleton width="1/2" />
			<Skeleton width="3/4" />
		</Stack>
	);

	return (
		<Page title="Integrations" description={description}>
			<Card>
				<Grid columns={{ min: 160 }} gap={6}>
					<Stat label="Configured" value={configuredCount} />
					<Stat label="Live" value={liveCount} />
				</Grid>
			</Card>

			<Grid columns={{ min: 320 }}>
				{clerkInstance ? (
					<Card
						href={clerkHref}
						title="Clerk"
						headingLevel={2}
						description="Sync this product's users from Clerk."
						actions={
							<Inline gap={1} wrap={false}>
								<StatusBadge tone={clerkState.tone}>
									{clerkState.label}
								</StatusBadge>
								<CopyButton
									value={clerkInstance.id}
									label="Copy Clerk instance ID"
									size="sm"
								/>
								<CopyButton
									label="Copy webhook URL"
									size="sm"
									value={getWebhookUrl(
										clerkInstance.product_id,
										clerkInstance.provider_type,
									)}
								/>
							</Inline>
						}
					>
						<Stack gap={3}>
							<DescriptionList layout="inline">
								<DescriptionItem term="Instance">
									<Text size="sm" mono truncate>
										{clerkInstance.id}
									</Text>
								</DescriptionItem>
							</DescriptionList>
							{clerkInstance.last_error ? (
								<Alert tone="warning" title="Clerk reported a failure">
									{clerkInstance.last_error}
								</Alert>
							) : null}
						</Stack>
					</Card>
				) : (
					<Card
						title="Clerk"
						headingLevel={2}
						description="Sync this product's users from Clerk."
						actions={
							<StatusBadge tone={clerkState.tone}>
								{clerkState.label}
							</StatusBadge>
						}
						footer={
							<Button
								variant="outline"
								leading={<PlugIcon />}
								onClick={handleConnectClerk}
								loading={createMutation.isPending}
							>
								Set up Clerk
							</Button>
						}
					>
						{isLoading ? loadingStatus : null}
						{createMutation.isError ? (
							<Text size="xs" tone="critical" role="alert">
								Clerk was not set up. Try again.
							</Text>
						) : null}
					</Card>
				)}

				<Card
					href={smtpInstance ? smtpHref : undefined}
					title="SMTP email"
					headingLevel={2}
					description="Outbound transactional email through any SMTP provider."
					actions={
						<StatusBadge tone={smtpState.tone}>{smtpState.label}</StatusBadge>
					}
					footer={
						smtpInstance ? undefined : (
							<ButtonLink
								href={smtpHref}
								variant="outline"
								leading={<PlugIcon />}
							>
								Set up SMTP
							</ButtonLink>
						)
					}
				>
					{isLoading ? (
						loadingStatus
					) : smtpInstance ? (
						<Stack gap={3}>
							<DescriptionList layout="inline">
								<DescriptionItem term="Instance">
									<Text size="sm" mono truncate>
										{smtpInstance.id}
									</Text>
								</DescriptionItem>
							</DescriptionList>
							{smtpInstance.last_error ? (
								<Alert tone="warning" title="SMTP reported a failure">
									{smtpInstance.last_error}
								</Alert>
							) : null}
						</Stack>
					) : null}
				</Card>
			</Grid>
		</Page>
	);
}
