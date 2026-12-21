import {
	type ProductOrganizationResponse,
	reactivateOrganization,
	suspendOrganization,
} from "@/client";
import { SuspensionReasonDialog } from "@/components/suspension/SuspensionReasonDialog";
import { SuspensionRecord } from "@/components/suspension/SuspensionStatus";
import { invalidateSuspensionQueries } from "@/components/suspension/invalidate-suspension-queries";
import { useToast } from "@nanostackorg/design-system";
import { useQueryClient } from "@tanstack/react-query";

interface OrganizationSuspensionDialogProps {
	productId: string;
	organization: ProductOrganizationResponse;
	onOpenChange: (open: boolean) => void;
}

export function OrganizationSuspensionDialog({
	productId,
	organization,
	onOpenChange,
}: OrganizationSuspensionDialogProps) {
	const toast = useToast();
	const queryClient = useQueryClient();
	const suspended = organization.status === "suspended";
	const path = { product_id: productId, organization_id: organization.id };

	return (
		<SuspensionReasonDialog
			action={suspended ? "reactivate" : "suspend"}
			title={
				suspended
					? `Reactivate ${organization.name}`
					: `Suspend ${organization.name}`
			}
			consequence={
				suspended
					? "Its members and API keys work again with the roles and permissions they had."
					: "This blocks every member and API key of the organization and stops its runs."
			}
			confirmLabel={
				suspended ? "Reactivate organization" : "Suspend organization"
			}
			failureMessage={
				suspended
					? "The organization was not reactivated."
					: "The organization was not suspended."
			}
			onOpenChange={onOpenChange}
			onConfirm={async (reason) => {
				const change = suspended ? reactivateOrganization : suspendOrganization;
				await change({ path, body: { reason }, throwOnError: true });
				await invalidateSuspensionQueries(queryClient);
				toast.show({
					tone: "success",
					title: suspended
						? `${organization.name} reactivated`
						: `${organization.name} suspended`,
				});
				return "close";
			}}
		>
			{suspended && organization.suspension ? (
				<SuspensionRecord suspension={organization.suspension} />
			) : null}
		</SuspensionReasonDialog>
	);
}
