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
	onDeleted?: () => void;
}

export function DeleteProductAPIKeyDialog({
	productId,
	apiKey,
	onDeleted,
}: DeleteProductAPIKeyDialogProps) {
	const queryClient = useQueryClient();
	const toast = useToast();

	const deleteMutation = useMutation({
		...deleteProductApiKeyMutation(),
	});

	return (
		<ConfirmDialog
			trigger={
				<IconButton
					icon={<TrashIcon />}
					label="Delete API Key"
					tone="critical"
					disabled={deleteMutation.isPending}
				/>
			}
			title={`Delete ${apiKey.name}?`}
			description="This permanently deletes the API key and revokes all access. It cannot be undone."
			confirmLabel="Delete API Key"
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
					description: `${apiKey.name} has been permanently removed`,
				});
				onDeleted?.();
			}}
		/>
	);
}
