import type { EmailTemplateResponse } from "@/client";
import { deleteEmailTemplateMutation } from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import { ConfirmDialog, useToast } from "@nanostackorg/design-system";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateEmailTemplates } from "./invalidateEmailTemplates";

interface DeleteEmailTemplateDialogProps {
	productId: string;
	template: EmailTemplateResponse;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function DeleteEmailTemplateDialog({
	productId,
	template,
	open,
	onOpenChange,
}: DeleteEmailTemplateDialogProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const { mutateAsync } = useMutation(deleteEmailTemplateMutation());

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={onOpenChange}
			title={`Delete ${template.name}?`}
			description="The template is deleted permanently, and this product can no longer send emails from it."
			confirmLabel="Delete template"
			onConfirm={async () => {
				try {
					await mutateAsync({
						path: { product_id: productId, email_template_id: template.id },
					});
				} catch (error) {
					throw new Error(
						getApiErrorMessage(error) ?? "The template was not deleted.",
					);
				}
				toast.show({
					tone: "success",
					title: "Template deleted",
					description: template.name,
				});
				void invalidateEmailTemplates(queryClient, productId);
			}}
		/>
	);
}
