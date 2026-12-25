import {
	RouterProvider,
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

/**
 * Minimal TanStack Router context for stories.
 *
 * Any component rendering a `<Link>` needs a router in scope, even when the
 * story only cares that the anchor exists. The memory history keeps navigation
 * inside the story — clicking a link changes the URL and renders nothing new,
 * which is exactly what a component-level story wants.
 *
 * A page that reads its own route's params needs that route matched: pass its
 * path as `routePath`, and an `initialPath` that fits it.
 */
export function StoryRouter({
	children,
	initialPath = "/",
	routePath,
}: {
	children: ReactNode;
	initialPath?: string;
	routePath?: string;
}) {
	const rootRoute = createRootRoute(
		routePath ? {} : { component: () => children },
	);
	const router = createRouter({
		routeTree: routePath
			? rootRoute.addChildren([
					createRoute({
						getParentRoute: () => rootRoute,
						path: routePath,
						component: () => children,
					}),
				])
			: rootRoute,
		history: createMemoryHistory({ initialEntries: [initialPath] }),
	});

	return <RouterProvider router={router} />;
}
