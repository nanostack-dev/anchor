import type { ProductResponse } from "@/client";
import { deleteProductMutation } from "@/client/@tanstack/react-query.gen";
import {
	ConfirmDialog,
	IconButton,
	useToast,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import type { ReactElement } from "react";

interface ProductDeleteDialogProps {
	product: ProductResponse;
	trigger?: ReactElement;
	/** Controlled open state; with it the dialog renders no trigger. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	onDeleted?: () => void;
}

export function ProductDeleteDialog({
	product,
	trigger,
	open,
	onOpenChange,
	onDeleted,
}: ProductDeleteDialogProps) {
	const toast = useToast();
	const deleteMutation = useMutation({
		...deleteProductMutation(),
	});
	const controlled = open !== undefined;

	if (product.config.protected && !controlled) {
		return (
			<IconButton
				icon={<TrashIcon />}
				label="Product protected from deletion"
				tone="critical"
				disabled
				title="Turn off Protected product in configuration before deleting"
			/>
		);
	}

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={onOpenChange}
			trigger={
				controlled
					? undefined
					: (trigger ?? (
							<IconButton
								icon={<TrashIcon />}
								label="Delete product"
								tone="critical"
								disabled={deleteMutation.isPending}
							/>
						))
			}
			title={`Delete ${product.name}?`}
			description="This permanently removes the product along with all associated data including API keys, users, organizations, and resources. It cannot be undone."
			confirmLabel="Delete product"
			onConfirm={async () => {
				await deleteMutation.mutateAsync({
					path: { product_id: product.id },
				});
				toast.show({ tone: "success", title: `${product.name} deleted` });
				onDeleted?.();
			}}
		/>
	);
}
