import type { ProductRoleResponse } from "@/client";
import {
	deleteProductRoleMutation,
	searchProductRolesQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Alert,
	ConfirmDialog,
	DescriptionItem,
	DescriptionList,
	Stack,
	useToast,
} from "@nanostackorg/design-system";
import { useMutation, useQueryClient } from "@tanstack/react-query";

interface DeleteProductRoleDialogProps {
	productId: string;
	role: ProductRoleResponse;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function DeleteProductRoleDialog({
	productId,
	role,
	open,
	onOpenChange,
}: DeleteProductRoleDialogProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const rolePermissions = role.permissions ?? [];

	const deleteMutation = useMutation({
		...deleteProductRoleMutation(),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: searchProductRolesQueryKey({
					path: { product_id: productId },
					body: {},
				}),
			});
			toast.show({
				tone: "success",
				title: "Role deleted",
				description: role.name,
			});
		},
	});

	const warningMessage =
		rolePermissions.length > 0
			? `This role has ${rolePermissions.length} permission${rolePermissions.length !== 1 ? "s" : ""} assigned. Deleting it may affect users who have this role. This will fail if the role is currently assigned to any users.`
			: "This will fail if the role is currently assigned to any users.";

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={onOpenChange}
			title={`Delete the role ${role.name}?`}
			description="This cannot be undone and permanently removes the role."
			confirmLabel="Delete role"
			onConfirm={async () => {
				try {
					await deleteMutation.mutateAsync({
						path: { product_id: productId, role_id: role.id },
					});
				} catch (error) {
					throw new Error(
						getApiErrorMessage(error) ?? "The role was not deleted.",
					);
				}
			}}
		>
			<Stack gap={3}>
				<DescriptionList layout="inline">
					<DescriptionItem term="Name">{role.name}</DescriptionItem>
					{role.description ? (
						<DescriptionItem term="Description">
							{role.description}
						</DescriptionItem>
					) : null}
					<DescriptionItem term="Permissions">
						{rolePermissions.length} permission
						{rolePermissions.length !== 1 ? "s" : ""}
					</DescriptionItem>
				</DescriptionList>
				<Alert tone="warning" title={warningMessage} />
			</Stack>
		</ConfirmDialog>
	);
}
