import { deletePlatformUserMutation } from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import { ConfirmDialog, useToast } from "@nanostackorg/design-system";
import { useMutation } from "@tanstack/react-query";

interface PlatformDeleteUserDialogProps {
	userId: string;
	userEmail: string;
	onDeleted: () => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function PlatformDeleteUserDialog({
	userId,
	userEmail,
	onDeleted,
	open,
	onOpenChange,
}: PlatformDeleteUserDialogProps) {
	const toast = useToast();
	const { mutateAsync } = useMutation(deletePlatformUserMutation());

	return (
		<ConfirmDialog
			title={`Delete platform user ${userEmail}?`}
			description="The user is removed from the platform and loses access to all resources. This cannot be undone."
			confirmLabel="Delete platform user"
			tone="critical"
			open={open}
			onOpenChange={onOpenChange}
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
