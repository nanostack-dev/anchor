import { ProductRedirect } from "@/components/common/ProductRedirect";
import { routeGuard } from "@/lib/route-auth";
import { rootRoute } from "@/routes/__root";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { createRoute } from "@tanstack/react-router";

function PlatformIntegrationsRedirect() {
	return (
		<ProductRedirect
			to={ROUTE_PATHS.PRODUCT_INTEGRATIONS}
			description="Select a product to manage integrations."
		/>
	);
}

export const platformIntegrationsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: ROUTE_PATHS.PLATFORM_INTEGRATIONS,
	component: PlatformIntegrationsRedirect,
	beforeLoad: routeGuard,
});
