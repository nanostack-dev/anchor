import { Page } from "@/components/common/Page";
import { PlatformInvitationDatatable } from "@/components/platform/PlatformInvitationDatatable";
import { Button } from "@nanostackorg/design-system";
import { PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";

export default function PlatformInvitationsPage() {
	const [createOpen, setCreateOpen] = useState(false);
	return (
		<Page
			title="Invitations"
			description="Platform invitations let a person register as a platform user. Copy a link to share it."
			actions={
				<Button
					variant="solid"
					tone="accent"
					leading={<PlusIcon />}
					onClick={() => setCreateOpen(true)}
				>
					Create invitation
				</Button>
			}
		>
			<PlatformInvitationDatatable
				createOpen={createOpen}
				onCreateOpenChange={setCreateOpen}
			/>
		</Page>
	);
}
