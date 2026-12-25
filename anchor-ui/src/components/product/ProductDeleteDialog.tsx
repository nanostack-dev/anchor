import type { ProductResponse } from "@/client";
import { deleteProductMutation } from "@/client/@tanstack/react-query.gen";
import { ConfirmDialog, useToast } from "@nanostackorg/design-system";
import { useMutation } from "@tanstack/react-query";

interface ProductDeleteDialogProps {
	product: ProductResponse;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onDeleted?: () => void;
}

export function ProductDeleteDialog({
	product,
	open,
	onOpenChange,
	onDeleted,
}: ProductDeleteDialogProps) {
	const toast = useToast();
	const deleteMutation = useMutation({
		...deleteProductMutation(),
	});

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={onOpenChange}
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
