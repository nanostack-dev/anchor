import { Page } from "@/components/common/Page";
import { EmptyState, FormSection } from "@nanostackorg/design-system";
import { UserIcon } from "@phosphor-icons/react";

export default function UserSettingsPage() {
	return (
		<Page
			title="User Settings"
			description="Manage your profile and account settings here."
		>
			<FormSection
				title="Profile"
				description="How you appear to other platform users."
			>
				<EmptyState
					size="sm"
					icon={<UserIcon />}
					title="Settings are coming soon"
					description="There are no additional settings to configure yet."
				/>
			</FormSection>
		</Page>
	);
}
