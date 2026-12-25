import { AuthenticatedLayout } from "@/components/layout/AuthenticatedLayout";
import type { AuthRouteContext } from "@/lib/route-auth";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
	Outlet,
	createRootRouteWithContext,
	useLocation,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";

export const rootRoute = createRootRouteWithContext<AuthRouteContext>()({
	component: __root,
});

function DevTools() {
	return (
		<>
			<TanStackRouterDevtools />
			<ReactQueryDevtools initialIsOpen={true} buttonPosition="bottom-right" />
		</>
	);
}

function __root() {
	const location = useLocation();

	if (
		location.pathname === "/login" ||
		location.pathname === "/register" ||
		location.pathname === "/init"
	) {
		return (
			<>
				<Outlet />
				<DevTools />
			</>
		);
	}

	return (
		<AuthenticatedLayout>
			<Outlet />
			<DevTools />
		</AuthenticatedLayout>
	);
}
