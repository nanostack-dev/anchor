import { Page } from "@/components/common/Page";
import { PlatformUserDatatable } from "@/components/platform/PlatformUserDatatable";

export default function PlatformUsersPage() {
	return (
		<Page
			title="Users"
			description="Platform users sign in to this console and manage the whole platform."
		>
			<PlatformUserDatatable />
		</Page>
	);
}
