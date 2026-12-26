import { Page } from "@/components/common/Page";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { ButtonLink } from "@nanostackorg/design-system";

export default function NotFoundPage() {
	return (
		<Page
			title="Page not found"
			description="There is no page at this address. Check the link, or start again from the Dashboard."
			breadcrumb={false}
		>
			<div>
				<ButtonLink href={ROUTE_PATHS.INDEX}>Go to the Dashboard</ButtonLink>
			</div>
		</Page>
	);
}
