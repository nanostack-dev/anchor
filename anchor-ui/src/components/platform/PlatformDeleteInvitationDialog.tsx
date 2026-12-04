import { deletePlatformInvitationMutation } from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	ConfirmDialog,
	IconButton,
	useToast,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import type { ReactElement } from "react";

type PlatformDeleteInvitationDialogProps = {
	invitationId: string;
	onDeleted?: () => void;
	/** The element that opens the dialog; defaults to a trash icon button. */
	trigger?: ReactElement;
};

export function PlatformDeleteInvitationDialog({
	invitationId,
	onDeleted,
	trigger,
}: PlatformDeleteInvitationDialogProps) {
	if (!invitationId) {
		throw new Error("invitationId is required");
	}
	const toast = useToast();
	const { mutateAsync } = useMutation(deletePlatformInvitationMutation());

	return (
		<ConfirmDialog
			title="Delete this platform invitation?"
			description="The invitation is deleted permanently. The invited person can no longer register with it."
			confirmLabel="Delete"
			tone="critical"
			trigger={
				trigger ?? (
					<IconButton
						tone="critical"
						variant="outline"
						icon={<TrashIcon />}
						label="Delete invitation"
					/>
				)
			}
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
