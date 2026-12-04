import {
	Card,
	DescriptionItem,
	DescriptionList,
} from "@nanostackorg/design-system";
import dayjs from "dayjs";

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
						{dayjs(instantiatedAt).format("D MMMM YYYY H:mm")}
					</time>
				</DescriptionItem>
			</DescriptionList>
		</Card>
	);
}
