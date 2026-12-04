import { getApiErrorMessage } from "@/lib/api-error";
import {
	ConfirmDialog,
	IconButton,
	useToast,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";

type DeleteOrganizationInvitationDialogProps = {
	email: string;
	onConfirm: () => Promise<unknown>;
};

export function DeleteOrganizationInvitationDialog({
	email,
	onConfirm,
}: DeleteOrganizationInvitationDialogProps) {
	const toast = useToast();

	return (
		<ConfirmDialog
			title={`Delete the invitation for ${email}?`}
			description="The invitation is deleted permanently. The invited person can no longer accept it."
			confirmLabel="Delete"
			tone="critical"
			trigger={
				<IconButton
					tone="critical"
					variant="outline"
					icon={<TrashIcon />}
					label={`Delete invitation for ${email}`}
				/>
			}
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
