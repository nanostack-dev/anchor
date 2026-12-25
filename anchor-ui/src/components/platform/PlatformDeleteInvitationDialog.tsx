import { deletePlatformInvitationMutation } from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import { ConfirmDialog, useToast } from "@nanostackorg/design-system";
import { useMutation } from "@tanstack/react-query";

type PlatformDeleteInvitationDialogProps = {
	invitationId: string;
	onDeleted?: () => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
};

export function PlatformDeleteInvitationDialog({
	invitationId,
	onDeleted,
	open,
	onOpenChange,
}: PlatformDeleteInvitationDialogProps) {
	const toast = useToast();
	const { mutateAsync } = useMutation(deletePlatformInvitationMutation());

	return (
		<ConfirmDialog
			title="Delete this platform invitation?"
			description="The invitation is deleted permanently. The invited person can no longer register with it."
			confirmLabel="Delete"
			tone="critical"
			open={open}
			onOpenChange={onOpenChange}
			onConfirm={async () => {
				try {
					await mutateAsync({ path: { invitation_id: invitationId } });
				} catch (error) {
					throw new Error(
						getApiErrorMessage(error) ?? "The invitation was not deleted.",
					);
				}
				toast.show({ tone: "success", title: "Invitation deleted" });
				onDeleted?.();
			}}
		/>
	);
}
