import {
	type ProductRequest,
	type ProductResponse,
	zProductConfigRequest,
	zProductOrganizationApiKeysConfigRequest,
	zProductRequest,
} from "@/client";
import { updateProductMutation } from "@/client/@tanstack/react-query.gen";
import { fieldErrorMessage } from "@/components/common/FormValidationError";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Button,
	Field,
	FormActions,
	FormSection,
	Input,
	Switch,
	Textarea,
	useToast,
} from "@nanostackorg/design-system";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { z } from "zod";
import { storeSavedProduct } from "./storeSavedProduct";

/**
 * Checks a value with the rule of the API and names that rule in plain words:
 * the generated schemas carry no messages, only "Invalid input".
 */
function text(apiRule: z.ZodType, rule: string, missing?: string) {
	return z.string().superRefine((value, ctx) => {
		if (missing && !value.trim())
			ctx.addIssue({ code: z.ZodIssueCode.custom, message: missing });
		else if (!apiRule.safeParse(value).success)
			ctx.addIssue({ code: z.ZodIssueCode.custom, message: rule });
	});
}

const productFormSchema = z.object({
	name: text(
		zProductRequest.shape.name,
		"Use 2 to 100 characters.",
		"Product name is required",
	),
	description: text(
		zProductRequest.shape.description,
		"Use at most 1,000 characters.",
	),
	protected: zProductConfigRequest.shape.protected,
	organizationApiKeyPrefix: text(
		zProductOrganizationApiKeysConfigRequest.shape.prefix,
		"Use 2 to 32 lowercase letters, digits and underscores. Start with a letter, and end with a letter or a digit.",
		"Organization API key prefix is required",
	),
});

type ProductFormData = z.infer<typeof productFormSchema>;

function formValues(product: ProductResponse): ProductFormData {
	return {
		protected: product.config.protected ?? false,
		name: product.name || "",
		description: product.description || "",
		organizationApiKeyPrefix:
			product.config.organization_api_keys.prefix || "anchor",
	};
}

interface ProductEditFormProps {
	product: ProductResponse;
	productId: string;
	onSuccess?: () => void;
	onCancel?: () => void;
}

export function ProductEditForm({
	product,
	productId,
	onSuccess,
	onCancel,
}: ProductEditFormProps) {
	const queryClient = useQueryClient();
	const toast = useToast();

	const form = useForm({
		defaultValues: formValues(product),
		onSubmit: async ({ value }) => {
			const result = productFormSchema.safeParse(value);
			if (!result.success) {
				return;
			}
			await onSubmit(result.data);
		},
		validators: {
			onChange: productFormSchema,
			onSubmit: productFormSchema,
		},
	});

	const updateMutation = useMutation({
		...updateProductMutation(),
		onSuccess: async (updated) => {
			await storeSavedProduct(queryClient, updated);
			toast.show({ tone: "success", title: "Product updated" });
			onSuccess?.();
		},
		onError: (error) => {
			toast.show({
				tone: "critical",
				title: "The product was not updated",
				description:
					getApiErrorMessage(error) ?? "The request did not finish. Try again.",
			});
		},
	});

	const onSubmit = async (values: ProductFormData) => {
		const updateData: ProductRequest = {
			name: values.name,
			description: values.description || "",
			config: {
				protected: values.protected,
				organization_api_keys: {
					prefix: values.organizationApiKeyPrefix,
				},
			},
		};

		await updateMutation.mutateAsync({
			path: { product_id: productId },
			body: updateData,
		});
	};

	React.useEffect(() => {
		const saved = formValues(product);
		if (!form.state.isDirty) {
			form.reset(saved);
			return;
		}
		for (const name of Object.keys(saved) as (keyof ProductFormData)[])
			if (!form.getFieldMeta(name)?.isDirty)
				form.setFieldValue(name, saved[name], { dontUpdateMeta: true });
	}, [product, form]);

	const pending = updateMutation.isPending;

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<div className="flex max-w-[40rem] flex-col">
				<FormSection
					title="Details"
					description="The name and description people see when they pick this product."
				>
					<form.Field name="name">
						{(field) => (
							<Field
								label="Product name"
								disabled={pending}
								error={fieldErrorMessage(field)}
							>
								<Input
									name={field.name}
									placeholder="Billing"
									value={field.state.value}
									onValueChange={(value) => field.handleChange(value)}
									onBlur={field.handleBlur}
								/>
							</Field>
						)}
					</form.Field>
					<form.Field name="description">
						{(field) => (
							<Field
								label="Description"
								optional
								disabled={pending}
								error={fieldErrorMessage(field)}
							>
								<Textarea
									name={field.name}
									placeholder="Invoices and payment accounts"
									rows={4}
									value={field.state.value || ""}
									onValueChange={(value) => field.handleChange(value)}
									onBlur={field.handleBlur}
								/>
							</Field>
						)}
					</form.Field>
				</FormSection>

				<FormSection
					title="Configuration"
					description="Deletion protection and how organization API keys are named."
				>
					<form.Field name="protected">
						{(field) => (
							<Switch
								name={field.name}
								label="Protected product"
								description="Prevents this product and its associated data from being deleted. Turn this off and save before deleting the product."
								checked={field.state.value ?? false}
								onCheckedChange={field.handleChange}
								onBlur={field.handleBlur}
								disabled={pending}
							/>
						)}
					</form.Field>
					<form.Field name="organizationApiKeyPrefix">
						{(field) => (
							<Field
								label="Organization API key prefix"
								description="Changing this prefix only affects newly generated organization API keys. Organization keys created with a previous prefix remain valid."
								disabled={pending}
								error={fieldErrorMessage(field)}
							>
								<Input
									mono
									name={field.name}
									placeholder="anchor"
									value={field.state.value}
									onValueChange={(value) => field.handleChange(value)}
									onBlur={field.handleBlur}
								/>
							</Field>
						)}
					</form.Field>
				</FormSection>

				<FormActions>
					<Button type="button" onClick={onCancel} disabled={pending}>
						Cancel
					</Button>
					<form.Subscribe
						selector={(state) =>
							[
								state.canSubmit,
								state.isSubmitting,
								state.isDirty,
								state.isValidating,
								state.isValid,
							] as const
						}
					>
						{([canSubmit, isSubmitting, isDirty, isValidating, isValid]) => (
							<Button
								variant="solid"
								tone="accent"
								type="submit"
								loading={pending || isSubmitting}
								disabled={
									!canSubmit ||
									isSubmitting ||
									!isValid ||
									isValidating ||
									!isDirty ||
									pending
								}
							>
								Update product
							</Button>
						)}
					</form.Subscribe>
				</FormActions>
			</div>
		</form>
	);
}
