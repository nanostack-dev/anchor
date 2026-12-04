import type { ProductRoleResponse } from "@/client";
import {
	deleteProductRoleMutation,
	searchProductRolesQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { Box, IconButton } from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { DeleteDialog } from "../../common/dialogs/DeleteDialog";

interface DeleteProductRoleDialogProps {
	productId: string;
	role: ProductRoleResponse;
	trigger?: ReactElement;
	onDeleted?: () => void;
}

export function DeleteProductRoleDialog({
	productId,
	role,
	trigger,
	onDeleted,
}: DeleteProductRoleDialogProps) {
	const queryClient = useQueryClient();
	const rolePermissions = role.permissions ?? [];

	const deleteMutation = useMutation({
		...deleteProductRoleMutation(),
	});

	const handleDelete = async () => {
		await deleteMutation.mutateAsync({
			path: {
				product_id: productId,
				role_id: role.id,
			},
		});
		queryClient.invalidateQueries({
			queryKey: searchProductRolesQueryKey({
				path: { product_id: productId },
				body: {},
			}),
		});
	};

	const defaultTrigger = (
		<IconButton
			tone="critical"
			icon={<TrashIcon />}
			label="Delete role"
			loading={deleteMutation.isPending}
		/>
	);

	const warningMessage =
		rolePermissions.length > 0
			? `This role has ${rolePermissions.length} permission${rolePermissions.length !== 1 ? "s" : ""} assigned. Deleting it may affect users who have this role. This will fail if the role is currently assigned to any users.`
			: "This will fail if the role is currently assigned to any users.";

	return (
		<DeleteDialog
			trigger={trigger || defaultTrigger}
			entityType="Product Role"
			entityName={role.name}
			displayFields={[
				{ label: "Role Name", value: role.name },
				{
					label: "Description",
					value: (
						<Box as="span" className="text-right max-w-[200px] truncate">
							{role.description}
						</Box>
					),
					condition: !!role.description,
				},
				{
					label: "Permissions",
					value: (
						<Box as="span" className="text-sm text-fg-muted">
							{rolePermissions.length} permission
							{rolePermissions.length !== 1 ? "s" : ""}
						</Box>
					),
				},
			]}
			warningMessage={warningMessage}
			onDelete={handleDelete}
			onDeleted={onDeleted}
		/>
	);
}
