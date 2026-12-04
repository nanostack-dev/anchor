import { deletePlatformUserMutation } from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	ConfirmDialog,
	IconButton,
	useToast,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";

interface PlatformDeleteUserDialogProps {
	userId: string;
	userEmail: string;
	onDeleted: () => void;
	disabled?: boolean;
	/** Controlled open state; with it the dialog renders no trigger. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}

export function PlatformDeleteUserDialog({
	userId,
	userEmail,
	onDeleted,
	disabled = false,
	open,
	onOpenChange,
}: PlatformDeleteUserDialogProps) {
	const toast = useToast();
	const { mutateAsync, isPending } = useMutation(deletePlatformUserMutation());

	return (
		<ConfirmDialog
			title={`Delete platform user ${userEmail}?`}
			description="The user is removed from the platform and loses access to all resources. This cannot be undone."
			confirmLabel="Delete platform user"
			tone="critical"
			open={open}
			onOpenChange={onOpenChange}
			trigger={
				open === undefined ? (
					<IconButton
						tone="critical"
						variant="outline"
						icon={<TrashIcon />}
						label="Delete platform user"
						disabled={isPending || disabled}
					/>
				) : undefined
			}
			onConfirm={async () => {
				try {
					await mutateAsync({ path: { platform_user_id: userId } });
				} catch (error) {
					throw new Error(
						getApiErrorMessage(error) ?? "The platform user was not deleted.",
					);
				}
				toast.show({ tone: "success", title: `${userEmail} deleted` });
				onDeleted();
			}}
		/>
	);
}
