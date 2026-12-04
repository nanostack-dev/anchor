import type { ProductApiKeyResponse } from "@/client";
import { deleteProductApiKeyMutation } from "@/client/@tanstack/react-query.gen";
import {
	ConfirmDialog,
	IconButton,
	useToast,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

interface DeleteProductAPIKeyDialogProps {
	productId: string;
	apiKey: ProductApiKeyResponse;
	/** Controlled open state; with it the dialog renders no trigger. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	onDeleted?: () => void;
}

export function DeleteProductAPIKeyDialog({
	productId,
	apiKey,
	open,
	onOpenChange,
	onDeleted,
}: DeleteProductAPIKeyDialogProps) {
	const queryClient = useQueryClient();
	const toast = useToast();

	const deleteMutation = useMutation({
		...deleteProductApiKeyMutation(),
	});

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={onOpenChange}
			trigger={
				open === undefined ? (
					<IconButton
						icon={<TrashIcon />}
						label="Delete API key"
						tone="critical"
						disabled={deleteMutation.isPending}
					/>
				) : undefined
			}
			title={`Delete ${apiKey.name}?`}
			description="This permanently deletes the API key and revokes all access. It cannot be undone."
			confirmLabel="Delete API key"
			onConfirm={async () => {
				await deleteMutation.mutateAsync({
					path: {
						product_id: productId,
						api_key_id: apiKey.id,
					},
				});

				void queryClient.invalidateQueries({
					predicate: (query) =>
						(query.queryKey[0] as { _id?: string } | undefined)?._id ===
						"searchProductApiKeys",
				});

				toast.show({
					tone: "success",
					title: "API key deleted",
					description: `${apiKey.name} was permanently removed.`,
				});
				onDeleted?.();
			}}
		/>
	);
}
