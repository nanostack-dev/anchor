import type {
	CreatedProductApiKeyResponse,
	ProductApiKeyCreateRequest,
	ProductApiKeyUpdateRequest,
} from "@/client";
import {
	createProductApiKeyMutation,
	getProductApiKeyOptions,
	updateProductApiKeyMutation,
} from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { apiErrorHasCode, getApiErrorMessage } from "@/lib/api-error";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Badge,
	Button,
	ButtonLink,
	CopyButton,
	EmptyState,
	Field,
	FieldGroup,
	FormActions,
	FormSection,
	IconButton,
	Input,
	Skeleton,
	Stack,
	Switch,
	Text,
	Textarea,
	useToast,
} from "@nanostackorg/design-system";
import {
	EyeIcon,
	EyeSlashIcon,
	KeyIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ApiKeyPermissionSelector } from "./ApiKeyPermissionSelector";
import { basicInfo } from "./form-type";

interface ProductApiKeyFormProps {
	productId: string;
	productName: string;
	mode: "create" | "edit";
	apiKeyId?: string;
}

const NAME_MIN = 2;
const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;

export function ProductApiKeyForm({
	productId,
	productName,
	mode,
	apiKeyId,
}: ProductApiKeyFormProps) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const toast = useToast();
	const isEditMode = mode === "edit";

	const {
		data: existingApiKey,
		isLoading: isLoadingExisting,
		isError: existingError,
	} = useQuery({
		retry: (failureCount, error) =>
			failureCount < 3 && !apiErrorHasCode(error, "PRODUCT_API_KEY_NOT_FOUND"),
		...getProductApiKeyOptions({
			path: { product_id: productId, api_key_id: apiKeyId ?? "" },
		}),
		enabled: isEditMode && Boolean(apiKeyId),
	});

	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [mutable, setMutable] = useState(false);
	const [permissions, setPermissions] = useState<string[]>([]);
	const [nameTouched, setNameTouched] = useState(false);
	const [createdApiKey, setCreatedApiKey] =
		useState<CreatedProductApiKeyResponse | null>(null);

	const seeded = useRef(false);
	useEffect(() => {
		if (isEditMode && existingApiKey && !seeded.current) {
			setName(existingApiKey.name);
			setDescription(existingApiKey.description ?? "");
			setMutable(existingApiKey.mutable);
			setPermissions(
				existingApiKey.permissions?.map((p) => p.permission_name) ?? [],
			);
			seeded.current = true;
		}
	}, [isEditMode, existingApiKey]);

	const canEditPermissions = isEditMode && Boolean(existingApiKey?.mutable);
	const showPermissions = !isEditMode || canEditPermissions;

	const invalidateList = () => {
		void queryClient.invalidateQueries({
			predicate: (query) =>
				(query.queryKey[0] as { _id?: string } | undefined)?._id ===
				"searchProductApiKeys",
		});
	};

	const createMutation = useMutation({
		...createProductApiKeyMutation(),
		onSuccess: (response: CreatedProductApiKeyResponse) => {
			setCreatedApiKey(response);
			invalidateList();
			toast.show({
				tone: "success",
				title: "API key created",
				description: `${name} is ready`,
			});
		},
		onError: (error) =>
			toast.show({
				tone: "critical",
				title: "The API key was not created",
				description:
					getApiErrorMessage(error) ?? "The request did not finish. Try again.",
			}),
	});

	const updateMutation = useMutation({
		...updateProductApiKeyMutation(),
		onSuccess: () => {
			invalidateList();
			toast.show({
				tone: "success",
				title: "API key updated",
				description: `${name} was updated`,
			});
			void navigate({ to: ROUTE_PATHS.PRODUCT_API_KEYS });
		},
		onError: (error) =>
			toast.show({
				tone: "critical",
				title: "The API key was not updated",
				description:
					getApiErrorMessage(error) ?? "The request did not finish. Try again.",
			}),
	});

	const isSubmitting = createMutation.isPending || updateMutation.isPending;

	const detailsResult = basicInfo.safeParse({
		name,
		description: description || undefined,
		mutable,
	});
	const nameError =
		name.trim().length < NAME_MIN
			? `Name must be at least ${NAME_MIN} characters`
			: name.length > NAME_MAX
				? `Name must be less than ${NAME_MAX} characters`
				: null;
	const canSubmit =
		detailsResult.success && (!showPermissions || permissions.length > 0);

	const goBackToList = () =>
		void navigate({ to: ROUTE_PATHS.PRODUCT_API_KEYS });

	const handleSubmit = () => {
		setNameTouched(true);
		if (!canSubmit) return;
		if (isEditMode && existingApiKey) {
			const body: ProductApiKeyUpdateRequest = {
				name,
				description: description || undefined,
				permissions: canEditPermissions ? permissions : undefined,
			};
			updateMutation.mutate({
				path: { product_id: productId, api_key_id: existingApiKey.id },
				body,
			});
		} else {
			const body: ProductApiKeyCreateRequest = {
				name,
				description: description || undefined,
				mutable,
				permissions: permissions.length > 0 ? permissions : undefined,
			};
			createMutation.mutate({ path: { product_id: productId }, body });
		}
	};

	if (isEditMode && isLoadingExisting) {
		return (
			<Page title="Edit API key" variant="narrow">
				<div aria-busy="true">
					<Stack gap={4}>
						<Skeleton shape="text" width="1/2" />
						<Skeleton shape="rect" height="xl" />
					</Stack>
				</div>
			</Page>
		);
	}

	if (isEditMode && (existingError || !existingApiKey)) {
		return (
			<Page title="Edit API key" variant="narrow">
				<EmptyState
					icon={<WarningCircleIcon />}
					title="API key not found"
					description="This API key could not be found."
					actions={<Button onClick={goBackToList}>Back to API keys</Button>}
				/>
			</Page>
		);
	}

	if (createdApiKey) {
		return <CreatedPanel createdApiKey={createdApiKey} onDone={goBackToList} />;
	}

	return (
		<Page
			title={isEditMode ? "Edit API key" : "Create API key"}
			description={
				isEditMode
					? `Update the details and permissions for this API key in ${productName}.`
					: `Create a new API key to grant programmatic access to ${productName}.`
			}
			variant="narrow"
		>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					handleSubmit();
				}}
			>
				<div className="flex max-w-[40rem] flex-col">
					<FormSection
						title="Details"
						description="The name and purpose people see next to this key in the list."
					>
						<Field
							label="Name"
							error={nameTouched && nameError ? nameError : undefined}
						>
							<Input
								value={name}
								onValueChange={setName}
								onBlur={() => setNameTouched(true)}
								placeholder="billing-sync"
							/>
						</Field>
						<Field
							label="Description"
							optional
							description={`What the key is for, up to ${DESCRIPTION_MAX} characters.`}
							error={
								description.length > DESCRIPTION_MAX
									? `Description must be less than ${DESCRIPTION_MAX} characters`
									: undefined
							}
						>
							<Textarea
								value={description}
								onValueChange={setDescription}
								placeholder="Describe what this API key is used for…"
								rows={4}
							/>
						</Field>
						{!isEditMode && (
							<Switch
								label="Mutable permissions"
								description="Allow this key's permissions to be changed after creation. This can't be toggled later."
								checked={mutable}
								onCheckedChange={setMutable}
							/>
						)}
						{isEditMode && !canEditPermissions && (
							<Alert tone="info" title="Permissions are locked">
								This API key was created as immutable, so its permissions cannot
								be changed. You can still update its name and description.
							</Alert>
						)}
					</FormSection>

					{showPermissions && (
						<FormSection
							title="Permissions"
							description="Select at least one permission to grant this API key."
						>
							<ApiKeyPermissionSelector
								productId={productId}
								value={permissions}
								onChange={setPermissions}
								originalPermissions={
									existingApiKey?.permissions?.map((p) => p.permission_name) ??
									[]
								}
							/>
						</FormSection>
					)}

					{!isEditMode && (
						<div className="pb-6">
							<Alert tone="warning" title="The value is shown once">
								The API key value is shown only once, right after creation. Make
								sure to copy and store it securely.
							</Alert>
						</div>
					)}

					<FormActions>
						<ButtonLink href={ROUTE_PATHS.PRODUCT_API_KEYS}>Cancel</ButtonLink>
						<Button
							type="submit"
							variant="solid"
							tone="accent"
							loading={isSubmitting}
							disabled={!canSubmit}
						>
							{isEditMode ? "Update API key" : "Create API key"}
						</Button>
					</FormActions>
				</div>
			</form>
		</Page>
	);
}

/** Shown after a key is created: the one place its secret value appears. */
function CreatedPanel({
	createdApiKey,
	onDone,
}: {
	createdApiKey: CreatedProductApiKeyResponse;
	onDone: () => void;
}) {
	const [revealed, setRevealed] = useState(false);

	return (
		<Page
			title="API key created"
			description={`${createdApiKey.name} is ready to use.`}
			variant="narrow"
			actions={
				<Button variant="solid" tone="accent" onClick={onDone}>
					Done
				</Button>
			}
		>
			<Stack gap={6}>
				<Alert tone="warning" title="Copy your API key now">
					This is the only time the full value is shown. Store it somewhere
					secure.
				</Alert>

				<Field label="API key value">
					<Input
						mono
						readOnly
						type={revealed ? "text" : "password"}
						value={createdApiKey.value || "No value"}
						trailing={
							<>
								<IconButton
									size="sm"
									icon={revealed ? <EyeSlashIcon /> : <EyeIcon />}
									label={revealed ? "Hide value" : "Show value"}
									onClick={() => setRevealed((v) => !v)}
								/>
								<CopyButton
									size="sm"
									label="Copy value"
									value={createdApiKey.value ?? ""}
								/>
							</>
						}
					/>
				</Field>

				{createdApiKey.permissions && createdApiKey.permissions.length > 0 && (
					<FieldGroup
						legend={`Assigned permissions (${createdApiKey.permissions.length})`}
					>
						<div className="flex flex-wrap gap-2">
							{createdApiKey.permissions.map((permission) => (
								<Badge key={permission.permission_name} icon={<KeyIcon />}>
									<Text as="span" mono size="sm">
										{permission.permission_name}
									</Text>
								</Badge>
							))}
						</div>
					</FieldGroup>
				)}
			</Stack>
		</Page>
	);
}
