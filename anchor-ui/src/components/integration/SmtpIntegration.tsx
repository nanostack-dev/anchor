import {
	type CreateIntegrationInstanceData,
	type IntegrationInstanceResponse,
	IntegrationProviderType,
	type ListIntegrationInstancesData,
	type Options,
	type SmtpIntegrationConfig,
	type UpdateIntegrationInstanceData,
	zSmtpIntegrationConfig,
} from "@/client";
import {
	createIntegrationInstanceMutation,
	deleteIntegrationInstanceMutation,
	listIntegrationInstancesOptions,
	listIntegrationInstancesQueryKey,
	updateIntegrationInstanceMutation,
} from "@/client/@tanstack/react-query.gen";
import { LoadError } from "@/components/common/LoadError";
import { Page } from "@/components/common/Page";
import { StatusBadge } from "@/components/common/StatusBadge";
import { IntegrationDetailPage } from "@/components/integration/IntegrationDetailPage";
import { ProductNotFound } from "@/components/product/ProductNotFound";
import { useFormEdits } from "@/hooks/useFormEdits";
import { productIntegrationSmtpRoute } from "@/routes/platform/$productId.integration-smtp";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	ButtonLink,
	Card,
	ConfirmDialog,
	CopyButton,
	DescriptionItem,
	DescriptionList,
	Field,
	FormActions,
	FormSection,
	Inline,
	Skeleton,
	Stack,
	Switch,
	Text,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useMemo, useState } from "react";
import { z } from "zod";
import { useRouteProduct } from "./integrationProduct";

import { SmtpConfigForm, type SmtpFormState } from "./SmtpConfigForm";
import { storeSavedInstance } from "./storeSavedInstance";

// Field name mapping: OpenAPI snake_case → form camelCase keys
const API_TO_FORM_KEY: Partial<Record<string, keyof SmtpFormState>> = {
	host: "host",
	port: "port",
	username: "username",
	password: "password",
	from_address: "fromAddress",
	from_name: "fromName",
	reply_to: "replyTo",
};

// Augment the generated schema with required-field rules (all fields are optional in the spec).
const smtpConfigSchema = zSmtpIntegrationConfig.superRefine((val, ctx) => {
	if (!val.host?.trim()) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			message: "Host is required",
			path: ["host"],
		});
	}
	if (!val.port || val.port < 1 || val.port > 65535) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			message: "Port must be 1–65535",
			path: ["port"],
		});
	}
	if (!val.username?.trim()) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			message: "Username is required",
			path: ["username"],
		});
	}
	if (!val.from_address?.trim()) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			message: "From address is required",
			path: ["from_address"],
		});
	}
});

const smtpConfigSchemaCreate = smtpConfigSchema.superRefine((val, ctx) => {
	if (!val.password?.trim()) {
		ctx.addIssue({
			code: z.ZodIssueCode.custom,
			message: "Password is required for new instances",
			path: ["password"],
		});
	}
});

const EMPTY_FORM: SmtpFormState = {
	host: "",
	port: "587",
	encryption: "STARTTLS",
	authMethod: "PLAIN",
	username: "",
	password: "",
	fromAddress: "",
	fromName: "",
	replyTo: "",
	enabled: true,
};

function savedForm(
	instance: IntegrationInstanceResponse | null,
): SmtpFormState {
	const config = instance?.public_config;
	return {
		...EMPTY_FORM,
		enabled: instance?.is_enabled ?? EMPTY_FORM.enabled,
		host: config?.host ?? EMPTY_FORM.host,
		port: config?.port != null ? String(config.port) : EMPTY_FORM.port,
		encryption: config?.encryption ?? EMPTY_FORM.encryption,
		authMethod: config?.auth_method ?? EMPTY_FORM.authMethod,
		username: config?.username ?? EMPTY_FORM.username,
		fromAddress: config?.from_address ?? EMPTY_FORM.fromAddress,
		fromName: config?.from_name ?? EMPTY_FORM.fromName,
		replyTo: config?.reply_to ?? EMPTY_FORM.replyTo,
	};
}

export default function SmtpIntegrationPage() {
	const { productId } = productIntegrationSmtpRoute.useParams();
	const { activeProduct, isProductsLoading } = useRouteProduct(productId);
	const queryClient = useQueryClient();

	const [formErrors, setFormErrors] = useState<
		Partial<Record<keyof SmtpFormState, string>>
	>({});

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

	const smtpInstance = useMemo(
		() =>
			(listData?.items ?? []).find(
				(i) => i.provider_type === IntegrationProviderType.SMTP,
			) ?? null,
		[listData],
	);

	const {
		values: form,
		setField,
		settle,
		discard,
		isEdited,
	} = useFormEdits(savedForm(smtpInstance));
	const isConfigEdited = (Object.keys(EMPTY_FORM) as (keyof SmtpFormState)[])
		.filter((name) => name !== "enabled")
		.some(isEdited);

	const invalidateList = () => {
		queryClient.invalidateQueries({
			queryKey: listIntegrationInstancesQueryKey(listQueryOptions),
		});
	};

	const storeInstance = async (saved: IntegrationInstanceResponse) => {
		await storeSavedInstance(queryClient, saved);
		invalidateList();
	};

	const createMutation = useMutation({
		...createIntegrationInstanceMutation(),
		onSuccess: storeInstance,
	});

	const updateMutation = useMutation({
		...updateIntegrationInstanceMutation(),
		onSuccess: storeInstance,
	});

	const deleteMutation = useMutation({
		...deleteIntegrationInstanceMutation(),
		onSuccess: () => {
			invalidateList();
			discard();
			setFormErrors({});
		},
	});

	const isMutating =
		createMutation.isPending ||
		updateMutation.isPending ||
		deleteMutation.isPending;

	function validate(): boolean {
		const schema = smtpInstance ? smtpConfigSchema : smtpConfigSchemaCreate;
		const result = schema.safeParse(buildConfig());
		if (result.success) {
			setFormErrors({});
			return true;
		}
		const errors: Partial<Record<keyof SmtpFormState, string>> = {};
		for (const issue of result.error.issues) {
			const formKey = API_TO_FORM_KEY[issue.path[0] as string];
			if (formKey && !errors[formKey]) errors[formKey] = issue.message;
		}
		setFormErrors(errors);
		return false;
	}

	function buildConfig(): SmtpIntegrationConfig {
		return {
			host: form.host.trim(),
			port: form.port.trim() === "" ? 587 : Number(form.port) || 0,
			encryption: form.encryption as SmtpIntegrationConfig["encryption"],
			auth_method: form.authMethod as SmtpIntegrationConfig["auth_method"],
			username: form.username.trim(),
			...(form.password.trim() ? { password: form.password.trim() } : {}),
			from_address: form.fromAddress.trim(),
			...(form.fromName.trim() ? { from_name: form.fromName.trim() } : {}),
			...(form.replyTo.trim() ? { reply_to: form.replyTo.trim() } : {}),
		};
	}

	function handleCreate() {
		if (!validate()) return;
		const opts: Options<CreateIntegrationInstanceData> = {
			path: { product_id: productId },
			body: {
				provider_type: IntegrationProviderType.SMTP,
				config: buildConfig(),
			},
		};
		createMutation.mutate(opts, { onSuccess: () => settle(form) });
	}

	function handleUpdate() {
		if (!smtpInstance) return;
		if (!validate()) return;
		const body: UpdateIntegrationInstanceData["body"] = {
			is_enabled: form.enabled,
			...(isConfigEdited ? { config: buildConfig() } : {}),
		};
		const opts: Options<UpdateIntegrationInstanceData> = {
			path: { product_id: productId, integration_instance_id: smtpInstance.id },
			body,
		};
		updateMutation.mutate(opts, { onSuccess: () => settle(form) });
	}

	function handleDelete() {
		if (!smtpInstance) return;
		deleteMutation.mutate({
			path: { product_id: productId, integration_instance_id: smtpInstance.id },
		});
	}

	if (!activeProduct && !isProductsLoading) {
		return (
			<Page
				title="SMTP email"
				description="Send a product's transactional email through your SMTP provider."
			>
				<ProductNotFound />
			</Page>
		);
	}

	const integrationsHref = ROUTE_PATHS.PRODUCT_INTEGRATIONS.replace(
		"$productId",
		productId,
	);

	return (
		<IntegrationDetailPage
			breadcrumb={[
				{ label: "Integrations", href: integrationsHref },
				{ label: "SMTP email" },
			]}
			title="SMTP email"
			description="Send this product's transactional email through any SMTP provider: Proton Mail, SendGrid, Mailgun, AWS SES or a self-hosted relay."
			summary={
				isLoadingError
					? []
					: [
							{
								label: "Connection",
								value: smtpInstance
									? smtpInstance.is_enabled
										? "Live"
										: "Paused"
									: "Not configured",
							},
							{
								label: "Status",
								value: smtpInstance
									? smtpInstance.status.charAt(0).toUpperCase() +
										smtpInstance.status.slice(1).toLowerCase()
									: "—",
							},
							{
								label: "Last updated",
								value: smtpInstance
									? dayjs(smtpInstance.updated_at).format("D MMMM YYYY H:mm")
									: "Never",
							},
						]
			}
		>
			{isLoading ? (
				<Card aria-busy="true">
					<Stack gap={4}>
						<Skeleton height="lg" />
						<Skeleton height="lg" />
						<Skeleton height="lg" />
					</Stack>
				</Card>
			) : null}

			{isLoadingError ? (
				<LoadError
					title="The integrations did not load"
					error={listError}
					onRetry={() => void refetch()}
				/>
			) : null}

			{!isLoading && !isLoadingError && !smtpInstance ? (
				<>
					<FormSection
						title="Configure SMTP"
						description="Enter your SMTP credentials to enable outbound email for this product."
					>
						<SmtpConfigForm
							form={form}
							setField={setField}
							errors={formErrors}
							isNew
						/>
						{createMutation.isError ? (
							<Alert
								tone="critical"
								live="assertive"
								title="The integration was not created"
							>
								Check credentials and try again.
							</Alert>
						) : null}
					</FormSection>
					<FormActions label="Create SMTP integration">
						<ButtonLink href={integrationsHref}>Cancel</ButtonLink>
						<Button
							variant="solid"
							tone="accent"
							onClick={handleCreate}
							loading={createMutation.isPending}
						>
							Create SMTP integration
						</Button>
					</FormActions>
				</>
			) : null}

			{smtpInstance ? (
				<>
					<Card title="Connection" headingLevel={2}>
						<Stack gap={4}>
							<DescriptionList layout="inline">
								<DescriptionItem term="Status">
									<StatusBadge
										tone={smtpInstance.is_enabled ? "success" : "neutral"}
									>
										{smtpInstance.is_enabled ? "Live" : "Paused"}
									</StatusBadge>
								</DescriptionItem>
								<DescriptionItem term="Instance ID">
									<Inline gap={1} wrap={false}>
										<Text size="sm" mono truncate>
											{smtpInstance.id}
										</Text>
										<CopyButton
											value={smtpInstance.id}
											label="Copy SMTP instance ID"
											size="sm"
										/>
									</Inline>
								</DescriptionItem>
							</DescriptionList>
							{smtpInstance.last_error ? (
								<Alert tone="critical" title="SMTP reported a recent failure">
									{smtpInstance.last_error}
								</Alert>
							) : null}
						</Stack>
					</Card>

					<FormSection
						title="Configuration"
						description="The saved password is never shown again. Leave it blank to keep the current one."
					>
						<Field label="Enabled">
							<Switch
								description="Pause without deleting configuration."
								checked={form.enabled}
								onCheckedChange={(checked) => setField("enabled", checked)}
							/>
						</Field>

						<SmtpConfigForm
							form={form}
							setField={setField}
							errors={formErrors}
							isNew={false}
						/>

						{updateMutation.isError ? (
							<Alert
								tone="critical"
								live="assertive"
								title="The SMTP settings were not saved"
							>
								Check the settings and try again.
							</Alert>
						) : null}
						{updateMutation.isSuccess ? (
							<Alert tone="success" title="Settings saved">
								Configuration updated.
							</Alert>
						) : null}
					</FormSection>
					<FormActions label="Update SMTP integration">
						<Button
							variant="solid"
							tone="accent"
							onClick={handleUpdate}
							loading={isMutating}
						>
							Update configuration
						</Button>
					</FormActions>

					<Card
						title="Danger zone"
						headingLevel={2}
						description="Delete this SMTP integration."
					>
						<ConfirmDialog
							trigger={
								<Button
									variant="outline"
									tone="critical"
									leading={<TrashIcon />}
									loading={deleteMutation.isPending}
								>
									Delete integration
								</Button>
							}
							title="Delete SMTP integration?"
							description="This removes the SMTP configuration. Emails cannot be sent until a new integration is created."
							confirmLabel="Delete"
							tone="critical"
							onConfirm={handleDelete}
						/>
					</Card>
				</>
			) : null}
		</IntegrationDetailPage>
	);
}
