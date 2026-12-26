// Route path constants to avoid circular dependencies
export const ROUTE_PATHS = {
	INIT: "/init",
	LOGIN: "/login",
	REGISTER: "/register",

	INDEX: "/",
	PLATFORM_USERS: "/platform/users",
	PLATFORM_INVITATIONS: "/platform/users/invitations",
	PLATFORM_INTEGRATIONS: "/platform/integrations",
	INTEGRATION_CLERK: "/platform/integration-clerk",
	PRODUCT_INTEGRATIONS: "/platform/$productId/integrations",
	PRODUCT_INTEGRATION_CLERK: "/platform/$productId/integration-clerk",
	PRODUCT_INTEGRATION_SMTP: "/platform/$productId/integration-smtp",
	PRODUCTS: "/products",

	PRODUCT_API_KEYS: "/products/product-api-keys",
	PRODUCT_API_KEY_NEW: "/products/product-api-keys/new",
	PRODUCT_API_KEY_EDIT: "/products/product-api-keys/$apiKeyId/edit",
	PRODUCT_USERS: "/products/users",
	PRODUCT_RESOURCE_TYPES: "/products/resources/types",
	PRODUCT_ROLES: "/products/resources/roles",
	PRODUCT_ROLE_NEW: "/products/resources/roles/new",
	PRODUCT_ROLE_DETAIL: "/products/resources/roles/$roleId",
	PRODUCT_PERMISSIONS: "/products/permissions",
	PRODUCT_RESOURCES_PERMISSIONS: "/products/resources/permissions",
	// Outside /permissions/ because a permission may be named "new".
	PRODUCT_RESOURCE_PERMISSION_NEW: "/products/resources/new-permission",
	PRODUCT_RESOURCE_PERMISSION_DETAIL:
		"/products/resources/permissions/$permissionName",
	PRODUCT_EDIT: "/products/$productId/edit",
	PRODUCT_EVENTS: "/products/events",

	PRODUCT_LICENSE_SCHEMA: "/products/licensing/schema",
	PRODUCT_LICENSE_TEMPLATES: "/products/licensing/templates",
	PRODUCT_LICENSE_TEMPLATE_NEW: "/products/licensing/templates/new",
	PRODUCT_LICENSE_TEMPLATE_DETAIL: "/products/licensing/templates/$templateId",
	ORGANIZATION_LICENSE: "/organizations/license",
	ORGANIZATION_LICENSE_DETAIL: "/organizations/license/$organizationId",
	ORGANIZATION_ROLES: "/organizations/license/$organizationId/roles",

	ORGANIZATIONS: "/organizations",
	ORGANIZATIONS_APIS_KEYS: "/organizations/api-keys",
	ORGANIZATION_MEMBERSHIPS: "/organization-memberships",

	EMAIL_TEMPLATES: "/products/email/templates",
	EMAIL_TEMPLATE_BUILDER: "/products/email/templates/$templateId",
	EMAIL_SENDS: "/products/email/sends",

	SETTINGS_USER: "/settings/user",
	SETTINGS_APP: "/settings/app",
} as const;

const GUEST_PAGES = [ROUTE_PATHS.LOGIN, ROUTE_PATHS.REGISTER, ROUTE_PATHS.INIT];

/** The page for guests at this address. The router also opens it for "/login/" and "/LOGIN". */
export const guestPageOf = (pathname: string) => {
	const page = pathname.toLowerCase().replace(/\/+$/, "");
	return GUEST_PAGES.find((guestPage) => guestPage === page);
};
