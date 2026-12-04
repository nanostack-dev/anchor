import {
	type CreateIntegrationInstanceData,
	IntegrationProviderType,
	type ListIntegrationInstancesData,
	type Options,
	type ProductResponse,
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
import { Page } from "@/components/common/Page";
import { IntegrationDetailPage } from "@/components/integration/IntegrationDetailPage";
import { useProduct } from "@/hooks/useProduct";
import { productIntegrationSmtpRoute } from "@/routes/platform/$productId.integration-smtp";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Badge,
	Button,
	ButtonLink,
	Card,
	ConfirmDialog,
	CopyButton,
	DescriptionItem,
	DescriptionList,
	EmptyState,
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
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { SmtpConfigForm, type SmtpFormState } from "./SmtpConfigForm";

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

export default function SmtpIntegrationPage() {
	const { productId } = productIntegrationSmtpRoute.useParams();
	const {
		currentProduct,
		products,
		selectProduct,
		isLoading: isProductsLoading,
	} = useProduct();
	const queryClient = useQueryClient();

	const routeProduct = useMemo(
		() => products.find((p) => p.id === productId) ?? null,
		[products, productId],
	);
	const activeProduct: ProductResponse | null =
		routeProduct ?? (currentProduct?.id === productId ? currentProduct : null);

	useEffect(() => {
		if (routeProduct && currentProduct?.id !== routeProduct.id) {
			selectProduct(routeProduct);
		}
	}, [routeProduct, currentProduct, selectProduct]);

	const [form, setForm] = useState<SmtpFormState>(EMPTY_FORM);
	const [formErrors, setFormErrors] = useState<
		Partial<Record<keyof SmtpFormState, string>>
	>({});
	// Track whether the user has touched config fields — if so, include config in the update payload.
	const configDirty = useRef(false);
	// Guard: populate form from server only once — never reset after saves/invalidations.
	const enabledInitialized = useRef(false);

	const listQueryOptions: Options<ListIntegrationInstancesData> = {
		path: { product_id: productId },
	};

	const { data: listData, isLoading } = useQuery({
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

	// Populate form on first load from server state. Password is never returned.
	useEffect(() => {
		if (smtpInstance && !enabledInitialized.current) {
			const pc = smtpInstance.public_config;
			setForm((prev) => ({
				...prev,
				enabled: smtpInstance.is_enabled,
				...(pc
					? {
							host: pc.host ?? prev.host,
							port: pc.port != null ? String(pc.port) : prev.port,
							encryption: pc.encryption ?? prev.encryption,
							authMethod: pc.auth_method ?? prev.authMethod,
							username: pc.username ?? prev.username,
							fromAddress: pc.from_address ?? prev.fromAddress,
							fromName: pc.from_name ?? prev.fromName,
							replyTo: pc.reply_to ?? prev.replyTo,
						}
					: {}),
			}));
			enabledInitialized.current = true;
		}
		if (!smtpInstance) {
			setForm(EMPTY_FORM);
			setFormErrors({});
			enabledInitialized.current = false;
			configDirty.current = false;
		}
	}, [smtpInstance]);

	const invalidateList = () => {
		queryClient.invalidateQueries({
			queryKey: listIntegrationInstancesQueryKey(listQueryOptions),
		});
	};

	const createMutation = useMutation({
		...createIntegrationInstanceMutation(),
		onSuccess: () => {
			invalidateList();
			// Reset password only after successful create so it's not re-submitted.
			setForm((prev) => ({ ...prev, password: "" }));
			configDirty.current = false;
		},
	});

	const updateMutation = useMutation({
		...updateIntegrationInstanceMutation(),
		onSuccess: () => {
			invalidateList();
			// Reset password after save — never keep it in memory longer than needed.
			setForm((prev) => ({ ...prev, password: "" }));
			configDirty.current = false;
		},
	});

	const deleteMutation = useMutation({
		...deleteIntegrationInstanceMutation(),
		onSuccess: () => {
			invalidateList();
			setForm(EMPTY_FORM);
			enabledInitialized.current = false;
			configDirty.current = false;
		},
	});

	const isMutating =
		createMutation.isPending ||
		updateMutation.isPending ||
		deleteMutation.isPending;

	function markConfigDirty() {
		configDirty.current = true;
	}

	function setFormField<K extends keyof SmtpFormState>(
		key: K,
		value: SmtpFormState[K],
	) {
		if (key !== "enabled") markConfigDirty();
		setForm((prev) => ({ ...prev, [key]: value }));
	}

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
			port: Number.parseInt(form.port, 10) || 587,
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
		createMutation.mutate(opts);
	}

	function handleUpdate() {
		if (!smtpInstance) return;
		if (!configDirty.current && !validate()) return;
		if (configDirty.current && !validate()) return;
		const body: UpdateIntegrationInstanceData["body"] = {
			is_enabled: form.enabled,
			...(configDirty.current ? { config: buildConfig() } : {}),
		};
		const opts: Options<UpdateIntegrationInstanceData> = {
			path: { product_id: productId, integration_instance_id: smtpInstance.id },
			body,
		};
		updateMutation.mutate(opts);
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
				<EmptyState
					title="Product not found"
					description="The product does not exist or you no longer have access to it."
				/>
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
			meta={
				<Inline>
					<Badge>Product: {activeProduct?.name ?? productId}</Badge>
					<Badge>Provider: SMTP</Badge>
				</Inline>
			}
			summary={[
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
			]}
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

			{!isLoading && !smtpInstance ? (
				<>
					<FormSection
						title="Configure SMTP"
						description="Enter your SMTP credentials to enable outbound email for this product."
					>
						<SmtpConfigForm
							form={form}
							setField={setFormField}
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
					<Card
						title="Connection"
						headingLevel={2}
						description="Runtime state of the SMTP integration."
					>
						<Stack gap={4}>
							<DescriptionList layout="inline">
								<DescriptionItem term="Status">
									<Badge tone={smtpInstance.is_enabled ? "success" : "neutral"}>
										{smtpInstance.is_enabled ? "Live" : "Paused"}
									</Badge>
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
						description="Update SMTP credentials and settings. The password is write-only once saved: leave it blank to keep the existing value."
					>
						<Field label="Enabled">
							<Switch
								description="Pause without deleting configuration."
								checked={form.enabled}
								onCheckedChange={(checked) =>
									setForm((prev) => ({ ...prev, enabled: checked }))
								}
							/>
						</Field>

						<SmtpConfigForm
							form={form}
							setField={setFormField}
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
