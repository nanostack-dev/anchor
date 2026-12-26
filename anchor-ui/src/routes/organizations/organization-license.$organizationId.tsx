import { routeGuard } from "@/lib/route-auth";
import OrganizationLicenseDetailPage from "@/pages/organization-license-detail";
import OrganizationLicenseHeadroomPage from "@/pages/organization-license-headroom";
import OrganizationRolesPage from "@/pages/organization-roles";
import { rootRoute } from "@/routes/__root";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { createRoute, redirect } from "@tanstack/react-router";

export const organizationLicenseDetailRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: ROUTE_PATHS.ORGANIZATION_LICENSE_DETAIL,
	component: OrganizationLicenseDetailPage,
	beforeLoad: routeGuard,
});

interface LicenseSearch {
	field?: string;
}

const validateLicenseSearch = (
	search: Record<string, unknown>,
): LicenseSearch => ({
	field: typeof search.field === "string" ? search.field : undefined,
});

export const organizationLicenseDetailIndexRoute = createRoute({
	getParentRoute: () => organizationLicenseDetailRoute,
	path: "/",
	/**
	 * The limit whose usage history is open lives in the URL, so a support
	 * conversation can be handed over as one link that opens on it.
	 */
	validateSearch: validateLicenseSearch,
	component: OrganizationLicenseHeadroomPage,
});

// Usage, values and changes were three pages before they became one. Their
// links still open the license.
const formerSectionRoute = <TPath extends string>(path: TPath) =>
	createRoute({
		getParentRoute: () => organizationLicenseDetailRoute,
		path,
		validateSearch: validateLicenseSearch,
		beforeLoad: ({ params, search }) => {
			throw redirect({
				to: ROUTE_PATHS.ORGANIZATION_LICENSE_DETAIL,
				params: params as { organizationId: string },
				search: { field: (search as LicenseSearch).field },
				replace: true,
			});
		},
	});

export const organizationLicenseUsageRoute = formerSectionRoute("usage");
export const organizationLicenseValuesRoute = formerSectionRoute("values");
export const organizationLicenseChangesRoute = formerSectionRoute("changes");

export const organizationRolesRoute = createRoute({
	getParentRoute: () => organizationLicenseDetailRoute,
	path: "roles",
	component: OrganizationRolesPage,
});
