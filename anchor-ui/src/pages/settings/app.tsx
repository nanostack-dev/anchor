import { Page } from "@/components/common/Page";
import { EmptyState, FormSection } from "@nanostackorg/design-system";
import { GearIcon } from "@phosphor-icons/react";

export default function AppSettingsPage() {
	return (
		<Page
			title="Application Settings"
			description="Manage application-wide settings here."
		>
			<FormSection
				title="General"
				description="Settings that apply to the whole console. The theme is in the top bar."
			>
				<EmptyState
					size="sm"
					icon={<GearIcon />}
					title="Settings are coming soon"
					description="There are no additional settings to configure yet."
				/>
			</FormSection>
		</Page>
	);
}
