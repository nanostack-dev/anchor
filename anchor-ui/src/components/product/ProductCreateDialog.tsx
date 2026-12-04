import type { ProductRequest } from "@/client";
import { createProductMutation } from "@/client/@tanstack/react-query.gen";
import { fieldErrorMessage } from "@/components/common/FormValidationError";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Button,
	Dialog,
	DialogClose,
	Field,
	Input,
	Stack,
	Textarea,
	useToast,
} from "@nanostackorg/design-system";
import { useForm } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { z } from "zod";

const productFormSchema = z.object({
	name: z
		.string()
		.min(1, "Product name is required")
		.min(2, "Product name must be at least 2 characters")
		.max(100, "Product name must be less than 100 characters")
		.trim(),
	description: z
		.string()
		.max(500, "Description must be less than 500 characters")
		.trim()
		.optional(),
});

type ProductFormData = z.infer<typeof productFormSchema>;

interface ProductCreateDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The element that opens the dialog; omit it to open it from elsewhere. */
	trigger?: ReactElement;
	onCreated?: (product: { id: string; name: string }) => void;
}

export function ProductCreateDialog({
	open,
	onOpenChange,
	trigger,
	onCreated,
}: ProductCreateDialogProps) {
	const toast = useToast();

	const form = useForm({
		defaultValues: {
			name: "",
			description: "",
		} as ProductFormData,
		onSubmit: async ({ value }) => {
			const result = productFormSchema.safeParse(value);
			if (!result.success) {
				return;
			}
			const requestData: ProductRequest = {
				name: value.name,
				description: value.description || "",
			};
			createProduct({ body: requestData });
		},
		validators: {
			onChange: productFormSchema,
			onSubmit: productFormSchema,
		},
	});

	const { mutate: createProduct, isPending: isCreating } = useMutation({
		...createProductMutation(),
		onSuccess: (product) => {
			toast.show({ tone: "success", title: `${product.name} created` });
			onOpenChange(false);
			form.reset();
			onCreated?.(product);
		},
		onError: (error) => {
			toast.show({
				tone: "critical",
				title: "The product was not created",
				description:
					getApiErrorMessage(error) ?? "The request did not finish. Try again.",
			});
		},
	});

	const handleOpenChange = (next: boolean) => {
		onOpenChange(next);
		if (!next) form.reset();
	};

	return (
		<Dialog
			open={open}
			onOpenChange={handleOpenChange}
			trigger={trigger}
			title="Create product"
			description="A product owns its permission catalog, roles, email templates and license schema."
			dismissible={false}
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
			footer={
				<>
					<DialogClose disabled={isCreating}>Cancel</DialogClose>
					<form.Subscribe
						selector={(state) => [state.canSubmit, state.isDirty] as const}
					>
						{([canSubmit, isDirty]) => (
							<Button
								variant="solid"
								tone="accent"
								type="submit"
								loading={isCreating}
								disabled={!canSubmit || !isDirty}
							>
								Create product
							</Button>
						)}
					</form.Subscribe>
				</>
			}
		>
			<Stack gap={4}>
				<form.Field name="name">
					{(field) => (
						<Field label="Product name" error={fieldErrorMessage(field)}>
							<Input
								name={field.name}
								placeholder="Billing"
								value={field.state.value}
								onValueChange={(value) => field.handleChange(value)}
								onBlur={field.handleBlur}
								disabled={isCreating}
							/>
						</Field>
					)}
				</form.Field>
				<form.Field name="description">
					{(field) => (
						<Field
							label="Description"
							optional
							error={fieldErrorMessage(field)}
						>
							<Textarea
								name={field.name}
								rows={3}
								value={field.state.value || ""}
								onValueChange={(value) => field.handleChange(value)}
								onBlur={field.handleBlur}
								disabled={isCreating}
							/>
						</Field>
					)}
				</form.Field>
			</Stack>
		</Dialog>
	);
}
