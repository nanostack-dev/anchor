import { Page } from "@/components/common/Page";
import { EmptyState, FormSection } from "@nanostackorg/design-system";
import { UserIcon } from "@phosphor-icons/react";

export default function UserSettingsPage() {
	return (
		<Page
			title="Account settings"
			description="Your profile and how you sign in to this console."
		>
			<FormSection
				title="Profile"
				description="How you appear to other platform users."
			>
				<EmptyState
					size="sm"
					icon={<UserIcon />}
					title="Settings are coming soon"
					description="There is nothing to configure here yet. Log out from the account menu in the top bar."
				/>
			</FormSection>
		</Page>
	);
}
