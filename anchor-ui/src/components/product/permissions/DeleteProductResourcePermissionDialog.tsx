import type { ProductPermissionResponse } from "@/client";
import {
	deleteProductResourcePermissionMutation,
	searchProductResourcePermissionsQueryKey,
	searchProductRolesOptions,
} from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Alert,
	ConfirmDialog,
	DescriptionItem,
	DescriptionList,
	IconButton,
	Inline,
	Spinner,
	Stack,
	Text,
	useToast,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

const LISTED_ROLES_LIMIT = 10;

function AffectedRoles({
	productId,
	permissionName,
	open,
}: {
	productId: string;
	permissionName: string;
	open: boolean;
}) {
	const roles = useQuery({
		...searchProductRolesOptions({
			path: { product_id: productId },
			body: {
				filter: { permissions: [permissionName] },
				pagination: { limit: LISTED_ROLES_LIMIT, offset: 0 },
			},
		}),
		enabled: open,
	});

	if (roles.isError) {
		return (
			<Text tone="muted" size="sm">
				Any roles or API keys currently using it will lose this permission
				immediately.
			</Text>
		);
	}

	if (!roles.data) {
		return (
			<Inline gap={2}>
				<Spinner />
				<Text tone="muted" size="sm">
					Checking which roles hold it...
				</Text>
			</Inline>
		);
	}

	const { items, total } = roles.data;
	const hiddenCount = total - items.length;
	return (
		<Stack gap={2}>
			{items.length === 0 ? (
				<Text tone="muted" size="sm">
					No role holds this permission.
				</Text>
			) : (
				<Alert tone="critical" title="Roles affected">
					These roles lose it: {items.map((role) => role.name).join(", ")}
					{hiddenCount > 0 && `, and ${hiddenCount} more`}
				</Alert>
			)}
			<Text tone="muted" size="sm">
				API keys currently using it will lose this permission immediately.
			</Text>
		</Stack>
	);
}

interface DeleteProductPermissionDialogProps {
	productId: string;
	permission: ProductPermissionResponse;
	/** Opens the dialog itself. Omit it and pass `open` to control the dialog. */
	trigger?: React.ReactElement;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	onDeleted?: () => void;
}

export function DeleteProductResourcePermissionDialog({
	productId,
	permission,
	trigger,
	open: openProp,
	onOpenChange,
	onDeleted,
}: DeleteProductPermissionDialogProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const [localOpen, setLocalOpen] = useState(false);
	const controlled = openProp !== undefined;
	const open = controlled ? openProp : localOpen;
	const setOpen = (next: boolean) => {
		if (!controlled) setLocalOpen(next);
		onOpenChange?.(next);
	};

	const deleteMutation = useMutation({
		...deleteProductResourcePermissionMutation(),
		onSuccess: () => {
			toast.show({
				tone: "success",
				title: "Permission deleted",
				description: permission.name,
			});
			queryClient.invalidateQueries({
				queryKey: searchProductResourcePermissionsQueryKey({
					path: { product_id: productId },
					body: {},
				}),
			});
			onDeleted?.();
		},
		onError: (error) => {
			console.error("Failed to delete product permission:", error);
			toast.show({
				tone: "critical",
				title: "The permission was not deleted",
				description:
					getApiErrorMessage(error) || "Failed to delete the permission.",
			});
		},
	});

	const defaultTrigger = (
		<IconButton
			tone="critical"
			variant="outline"
			icon={<TrashIcon />}
			label="Delete permission"
			loading={deleteMutation.isPending}
		/>
	);

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={setOpen}
			trigger={controlled ? undefined : trigger || defaultTrigger}
			title={`Delete the permission ${permission.name}?`}
			description="This cannot be undone and permanently removes the permission."
			confirmLabel="Delete permission"
			onConfirm={async () => {
				await deleteMutation.mutateAsync({
					path: {
						product_id: productId,
						permission_name: permission.name,
					},
				});
			}}
		>
			<Stack gap={3}>
				<DescriptionList layout="inline">
					<DescriptionItem term="Permission name">
						<Text as="span" mono size="sm">
							{permission.name}
						</Text>
					</DescriptionItem>
					{permission.description ? (
						<DescriptionItem term="Description">
							{permission.description}
						</DescriptionItem>
					) : null}
				</DescriptionList>
				<AffectedRoles
					productId={productId}
					permissionName={permission.name}
					open={open}
				/>
			</Stack>
		</ConfirmDialog>
	);
}
