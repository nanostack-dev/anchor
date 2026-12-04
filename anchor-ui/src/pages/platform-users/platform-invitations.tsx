import { Page } from "@/components/common/Page";
import { PlatformInvitationDatatable } from "@/components/platform/PlatformInvitationDatatable";

export default function PlatformInvitationsPage() {
	return (
		<Page
			title="Invitations"
			description="Platform invitations let a person register as a platform user. Copy a link to share it."
		>
			<PlatformInvitationDatatable />
		</Page>
	);
}
