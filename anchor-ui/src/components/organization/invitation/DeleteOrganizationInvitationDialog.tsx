import { getApiErrorMessage } from "@/lib/api-error";
import { ConfirmDialog, useToast } from "@nanostackorg/design-system";

type DeleteOrganizationInvitationDialogProps = {
	email: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onConfirm: () => Promise<unknown>;
};

export function DeleteOrganizationInvitationDialog({
	email,
	open,
	onOpenChange,
	onConfirm,
}: DeleteOrganizationInvitationDialogProps) {
	const toast = useToast();

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={onOpenChange}
			title={`Delete the invitation for ${email}?`}
			description="The invitation is deleted permanently. The invited person can no longer accept it."
			confirmLabel="Delete"
			tone="critical"
			onConfirm={async () => {
				try {
					await onConfirm();
				} catch (error) {
					throw new Error(
						getApiErrorMessage(error) ?? "The invitation was not deleted.",
					);
				}
				toast.show({ tone: "success", title: "Invitation deleted" });
			}}
		/>
	);
}
