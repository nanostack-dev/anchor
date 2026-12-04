import type { ProductResourcePermissionResponse } from "@/client";
import { createProductResourcePermissionMutation } from "@/client/@tanstack/react-query.gen";
import { zCreateProductResourcePermissionRequest } from "@/client/zod.gen";
import {
	ResourceTypeSelect,
	useScopeTypes,
} from "@/components/product/resource-types/ResourceTypeSelect";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Alert,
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

export interface CreateProductResourcePermissionFormProps {
	productId: string;
	initialResourceType?: string;
	onCreated: (permission: ProductResourcePermissionResponse) => void;
	onCancel: () => void;
}

const prefix = (slug: string) => (slug ? `${slug}:` : "");

export function CreateProductResourcePermissionForm({
	productId,
	initialResourceType = "",
	onCreated,
	onCancel,
}: CreateProductResourcePermissionFormProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const types = useScopeTypes(productId).data;
	const [chosenType, setResourceType] = useState(initialResourceType);
	const resourceType =
		types && !types.some((type) => type.slug === chosenType) ? "" : chosenType;
	const [name, setName] = useState(prefix(initialResourceType));
	const [description, setDescription] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const create = useMutation({
		...createProductResourcePermissionMutation(),
		onSuccess: (permission) => {
			void queryClient.invalidateQueries({
				predicate: (cached) => {
					const [key] = cached.queryKey as [{ _id?: string }];
					return key?._id === "searchProductResourcePermissions";
				},
			});
			toast.show({
				tone: "success",
				title: "Permission created",
				description: permission.name,
			});
			onCreated(permission);
		},
	});

	const parsed = zCreateProductResourcePermissionRequest.safeParse({
		name: name.trim(),
		description: description.trim() || undefined,
		resource_type: resourceType || undefined,
	});
	const issues = parsed.success ? [] : parsed.error.issues;
	const problem = (field: string) =>
		issues.some((issue) => issue.path[0] === field);
	const nameError = problem("name")
		? name.trim().length < 2
			? "Give the permission a name of at least 2 characters."
			: "Use at most 200 characters."
		: undefined;
	const typeError = problem("resource_type")
		? "Choose the resource type this permission applies to."
		: undefined;
	const descriptionError = problem("description")
		? "Use at most 500 characters."
		: undefined;

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				setSubmitted(true);
				if (!parsed.success) return;
				create.mutate({ path: { product_id: productId }, body: parsed.data });
			}}
		>
			<Stack gap={6}>
				{create.isError && (
					<Alert
						tone="critical"
						title="Anchor didn't create the permission"
						live="assertive"
					>
						{getApiErrorMessage(create.error) ?? "Try again in a moment."}
					</Alert>
				)}
				<FormSection
					title="Permission"
					description="Roles scoped to the resource type, or to a type above it, can hold the permission."
				>
					<Field
						label="Resource type"
						description="It never changes after you create the permission."
						error={submitted ? typeError : undefined}
					>
						<ResourceTypeSelect
							id="permission-resource-type"
							productId={productId}
							value={resourceType}
							onChange={(slug) => {
								if (
									!name.trim() ||
									[prefix(resourceType), prefix(chosenType)].includes(name)
								)
									setName(prefix(slug));
								setResourceType(slug);
							}}
						/>
					</Field>
					<Field
						label="Name"
						description="Unique in the product. A type:action form reads well, but any name works."
						error={submitted ? nameError : undefined}
					>
						<Input
							mono
							value={name}
							maxLength={220}
							placeholder="document:view"
							onValueChange={setName}
						/>
					</Field>
					<Field label="Description" optional error={descriptionError}>
						<Textarea
							value={description}
							rows={3}
							onValueChange={setDescription}
						/>
					</Field>
				</FormSection>
				<FormActions>
					<Button type="button" onClick={onCancel}>
						Cancel
					</Button>
					<Button
						type="submit"
						variant="solid"
						tone="accent"
						loading={create.isPending}
						disabled={!resourceType || !name.trim()}
					>
						Create permission
					</Button>
				</FormActions>
			</Stack>
		</form>
	);
}
