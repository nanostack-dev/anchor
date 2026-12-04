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
		<Card title="Tier" headingLevel={2} padding="sm">
			<DescriptionList>
				<DescriptionItem term="Template">{templateName}</DescriptionItem>
				<DescriptionItem term="Instantiated">
					<time dateTime={instantiatedAt}>
						{dayjs(instantiatedAt).format("D MMMM YYYY H:mm")}
					</time>
				</DescriptionItem>
			</DescriptionList>
		</Card>
	);
}
