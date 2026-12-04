import {
	Card,
	DescriptionItem,
	DescriptionList,
} from "@nanostackorg/design-system";
import { DateTime } from "../common/DateTime";

export function OrganizationLicenseIdentity({
	templateName,
	instantiatedAt,
}: { templateName: string; instantiatedAt: string }) {
	return (
		<Card title="Current tier" headingLevel={2}>
			<DescriptionList>
				<DescriptionItem term="Template">{templateName}</DescriptionItem>
				<DescriptionItem term="On tier since">
					<time dateTime={instantiatedAt}>
						<DateTime value={instantiatedAt} />
					</time>
				</DescriptionItem>
			</DescriptionList>
		</Card>
	);
}
