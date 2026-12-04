import { Page } from "@/components/common/Page";
import { EmailSendsDatatable } from "@/components/email/EmailSendsDatatable";

export default function EmailSendsPage() {
	return (
		<Page
			title="Send history"
			description="Every email this product sent, with its delivery status."
			variant="full"
		>
			<EmailSendsDatatable />
		</Page>
	);
}
