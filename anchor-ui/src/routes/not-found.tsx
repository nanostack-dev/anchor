import { routeGuard } from "@/lib/route-auth";
import NotFoundPage from "@/pages/not-found";
import { rootRoute } from "@/routes/__root";
import { createRoute } from "@tanstack/react-router";

/** Every address that no other route takes. The guard sends a guest to log in. */
export const notFoundRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "$",
	component: NotFoundPage,
	beforeLoad: routeGuard,
});
