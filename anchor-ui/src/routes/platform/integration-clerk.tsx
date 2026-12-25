import { ProductRedirect } from "@/components/common/ProductRedirect";
import { routeGuard } from "@/lib/route-auth";
import { rootRoute } from "@/routes/__root";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { createRoute } from "@tanstack/react-router";

function IntegrationClerkRedirect() {
	return (
		<ProductRedirect
			to={ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK}
			description="Select a product to manage its Clerk integration."
		/>
	);
}

export const integrationClerkRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: ROUTE_PATHS.INTEGRATION_CLERK,
	component: IntegrationClerkRedirect,
	beforeLoad: routeGuard,
});
