import { Page } from "@/components/common/Page";
import { EmptyState, FormSection } from "@nanostackorg/design-system";
import { GearIcon } from "@phosphor-icons/react";

export default function AppSettingsPage() {
	return (
		<Page
			title="App settings"
			description="Settings that apply to the whole console, for every platform user."
		>
			<FormSection
				title="General"
				description="Console-wide preferences will appear here."
			>
				<EmptyState
					size="sm"
					icon={<GearIcon />}
					title="Settings are coming soon"
					description="There is nothing to configure here yet. Change the theme and contrast from the theme menu in the top bar."
				/>
			</FormSection>
		</Page>
	);
}
