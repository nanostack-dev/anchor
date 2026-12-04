import {
	type LicenseSchemaResponse,
	type LicenseTemplateResponse,
	type LicenseTemplateValues,
	zLicenseTemplateCreateRequest,
} from "@/client";
import {
	createLicenseTemplateMutation,
	getLicenseTemplateQueryKey,
	updateLicenseTemplateMutation,
} from "@/client/@tanstack/react-query.gen";
import { FormAlert } from "@/components/common/FormAlert";
import { getApiErrorMessage, getApiFieldErrors } from "@/lib/api-error";
import {
	Button,
	Field,
	FormActions,
	FormSection,
	Input,
	Stack,
	Textarea,
	useToast,
} from "@nanostackorg/design-system";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { LicenseValueFields } from "./LicenseValueFields";
import { isFieldValueSet } from "./license-field-format";

interface LicenseTemplateFormProps {
	productId: string;
	schema: LicenseSchemaResponse;
	template?: LicenseTemplateResponse;
	onCancel: () => void;
	onSaved: (template: LicenseTemplateResponse) => void;
}

export function LicenseTemplateForm({
	productId,
	schema,
	template,
	onCancel,
	onSaved,
}: LicenseTemplateFormProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const [name, setName] = useState(template?.name ?? "");
	const [description, setDescription] = useState(template?.description ?? "");
	const [values, setValues] = useState<LicenseTemplateValues>(() => ({
		...template?.values,
	}));
	const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
	const [generalError, setGeneralError] = useState<string>();
	const handleSuccess = (saved: LicenseTemplateResponse) => {
		queryClient.setQueryData(
			getLicenseTemplateQueryKey({
				path: { product_id: productId, license_template_id: saved.id },
			}),
			saved,
		);
		void queryClient.invalidateQueries({
			predicate: (query) =>
				(query.queryKey[0] as { _id?: string } | undefined)?._id ===
				"searchLicenseTemplates",
		});
		toast.show({
			tone: "success",
			title: template ? "License template updated" : "License template created",
			description: saved.name,
		});
		onSaved(saved);
	};
	const handleError = (error: unknown) => {
		setFieldErrors(getApiFieldErrors(error));
		setGeneralError(
			getApiErrorMessage(error) ?? "Failed to save license template.",
		);
	};
	const createMutation = useMutation({
		...createLicenseTemplateMutation(),
		onSuccess: handleSuccess,
		onError: handleError,
	});
	const updateMutation = useMutation({
		...updateLicenseTemplateMutation(),
		onSuccess: handleSuccess,
		onError: handleError,
	});
	const isSubmitting = createMutation.isPending || updateMutation.isPending;

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		if (isSubmitting || template?.status === "ARCHIVED") return;
		setGeneralError(undefined);
		const validation = zLicenseTemplateCreateRequest
			.superRefine((body, context) => {
				if (!body.name.trim())
					context.addIssue({
						code: "custom",
						path: ["name"],
						message: "Name is required.",
					});
				for (const field of schema.fields) {
					if (!isFieldValueSet(field.type, values[field.name]))
						context.addIssue({
							code: "custom",
							path: ["values", field.name],
							message: "This field is required.",
						});
				}
			})
			.safeParse({
				name: name.trim(),
				description: description.trim(),
				values: Object.fromEntries(
					schema.fields.map((field) => [field.name, values[field.name]]),
				),
			});
		if (!validation.success) {
			setFieldErrors(
				Object.fromEntries(
					validation.error.issues.map((issue) => [
						String(issue.path.at(-1)),
						issue.message,
					]),
				),
			);
			return;
		}
		setFieldErrors({});
		if (template) {
			updateMutation.mutate({
				path: { product_id: productId, license_template_id: template.id },
				body: validation.data,
			});
		} else {
			createMutation.mutate({
				path: { product_id: productId },
				body: validation.data,
			});
		}
	};

	return (
		<form onSubmit={handleSubmit}>
			<Stack gap={8}>
				<FormAlert message={generalError} />
				<FormSection
					title="Template"
					description="A name operators recognise the tier by, and what it is for."
				>
					<Stack gap={4}>
						<Field
							label="Name"
							error={fieldErrors.name}
							disabled={isSubmitting}
						>
							<Input
								value={name}
								onValueChange={setName}
								placeholder="Pro"
								maxLength={120}
							/>
						</Field>
						<Field
							label="Description"
							description="Optional."
							disabled={isSubmitting}
						>
							<Textarea
								value={description}
								onValueChange={setDescription}
								rows={2}
							/>
						</Field>
					</Stack>
				</FormSection>
				<FormSection
					title="License values"
					description={
						template
							? "Changes propagate to organizations following this template. Their adjusted fields stay unchanged."
							: "Set a value for every field in this product’s license schema."
					}
				>
					<LicenseValueFields
						fields={schema.fields}
						values={values}
						onChange={(fieldName, value) =>
							setValues((previous) => ({ ...previous, [fieldName]: value }))
						}
						errors={fieldErrors}
						disabled={isSubmitting}
					/>
				</FormSection>
				<FormActions>
					<Button type="button" onClick={onCancel} disabled={isSubmitting}>
						Cancel
					</Button>
					<Button
						variant="solid"
						tone="accent"
						type="submit"
						loading={isSubmitting}
					>
						{template ? "Save Template" : "Create Template"}
					</Button>
				</FormActions>
			</Stack>
		</form>
	);
}
