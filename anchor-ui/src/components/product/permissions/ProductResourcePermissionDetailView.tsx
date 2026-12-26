import type { ProductResourcePermissionResponse } from "@/client";
import {
	getProductResourcePermissionQueryKey,
	searchProductResourcePermissionsQueryKey,
	updateProductResourcePermissionMutation,
} from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { useScopeTypes } from "@/components/product/resource-types/ResourceTypeSelect";
import { typeName } from "@/components/product/resource-types/resource-type-scope";
import { getApiErrorMessage } from "@/lib/api-error";
import { storeSaved } from "@/lib/store-saved";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	ButtonLink,
	Card,
	DescriptionItem,
	DescriptionList,
	Field,
	FormActions,
	FormSection,
	Input,
	Textarea,
	useToast,
} from "@nanostackorg/design-system";
import { PencilSimpleIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DateTime } from "../../common/DateTime";

interface ProductResourcePermissionDetailViewProps {
	productId: string;
	permission: ProductResourcePermissionResponse;
	editing: boolean;
	onCancel: () => void;
	onSaved: () => void;
}

export function ProductResourcePermissionDetailView({
	productId,
	permission,
	editing,
	onCancel,
	onSaved,
}: ProductResourcePermissionDetailViewProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const scopeName = typeName(
		useScopeTypes(productId).data ?? [],
		permission.resource_type,
	);
	const [description, setDescription] = useState(permission.description ?? "");
	const updateMutation = useMutation({
		...updateProductResourcePermissionMutation(),
		onSuccess: async (saved) => {
			await storeSaved<ProductResourcePermissionResponse>(
				queryClient,
				getProductResourcePermissionQueryKey({
					path: { product_id: productId, permission_name: permission.name },
				}),
				saved,
			);
			void queryClient.invalidateQueries({
				queryKey: searchProductResourcePermissionsQueryKey({
					path: { product_id: productId },
					body: {},
				}),
			});
			toast.show({ tone: "success", title: "Resource permission updated" });
			onSaved();
		},
		onError: (error) => {
			toast.show({
				tone: "critical",
				title: "The permission was not updated",
				description: getApiErrorMessage(error) || undefined,
			});
		},
	});

	return (
		<Page
			narrow={editing}
			breadcrumb={[
				{
					label: "Resource permissions",
					href: ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS,
				},
				{ label: permission.name },
			]}
			title={editing ? `Edit ${permission.name}` : permission.name}
			description={permission.description || "No description."}
			actions={
				editing ? undefined : (
					<ButtonLink
						href={`${ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_DETAIL.replace(
							"$permissionName",
							encodeURIComponent(permission.name),
						)}?${new URLSearchParams({ edit: "true" }).toString()}`}
						variant="solid"
						tone="accent"
						leading={<PencilSimpleIcon />}
					>
						Edit permission
					</ButtonLink>
				)
			}
		>
			{editing ? (
				<form
					onSubmit={(event) => {
						event.preventDefault();
						updateMutation.mutate({
							path: { product_id: productId, permission_name: permission.name },
							body: { description },
						});
					}}
				>
					<FormSection
						title="Permission"
						description="Only the description can change after the permission is created."
					>
						<Field
							label="Name"
							description="The permission name cannot be changed."
						>
							<Input value={permission.name} mono readOnly disabled />
						</Field>
						<Field
							label="Resource type"
							description="A permission's resource type never changes."
						>
							<Input value={scopeName} readOnly disabled />
						</Field>
						<Field label="Description" optional>
							<Textarea
								value={description}
								onValueChange={setDescription}
								rows={5}
							/>
						</Field>
						{updateMutation.isError && (
							<Alert
								tone="critical"
								title="The permission was not updated"
								live="assertive"
							>
								{getApiErrorMessage(updateMutation.error) ||
									"Could not update permission. Try again."}
							</Alert>
						)}
					</FormSection>
					<FormActions>
						<Button type="button" onClick={onCancel}>
							Cancel
						</Button>
						<Button
							type="submit"
							variant="solid"
							tone="accent"
							loading={updateMutation.isPending}
						>
							Save changes
						</Button>
					</FormActions>
				</form>
			) : (
				<section aria-label="Resource permission details">
					<Card>
						<DescriptionList layout="inline">
							<DescriptionItem term="Resource type">
								{scopeName}
							</DescriptionItem>
							<DescriptionItem term="Created">
								<DateTime value={permission.created_at} />
							</DescriptionItem>
							<DescriptionItem term="Updated">
								<DateTime value={permission.updated_at} />
							</DescriptionItem>
						</DescriptionList>
					</Card>
				</section>
			)}
		</Page>
	);
}
