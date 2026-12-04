import { describe, expect, it } from "vitest";
import {
	navigationScopeOf,
	pageTitleOf,
	productSwitchTarget,
	tabbedPageOf,
} from "./navigation";

describe("navigation", () => {
	it("resolves a detail page to its list when the Product switches", () => {
		expect(productSwitchTarget("/products/resources/roles/role_1")).toBe(
			"/products/resources/roles",
		);
		expect(productSwitchTarget("/organizations/license/org_1/usage")).toBe(
			"/organizations/license",
		);
		expect(productSwitchTarget("/platform/prod_1/integration-smtp")).toBe(
			"/platform/$productId/integrations",
		);
		expect(productSwitchTarget("/products")).toBeUndefined();
	});

	it("names the scope of each page", () => {
		expect(navigationScopeOf("/")).toBe("product");
		expect(navigationScopeOf("/products/users")).toBe("product");
		expect(navigationScopeOf("/products")).toBe("platform");
		expect(navigationScopeOf("/platform/users/invitations")).toBe("platform");
		expect(navigationScopeOf("/settings/user")).toBe("platform");
	});

	it("shows tabs only on a tab's own page", () => {
		expect(tabbedPageOf("/organizations/api-keys")?.tab.title).toBe("API keys");
		expect(tabbedPageOf("/organizations/license/org_1")).toBeUndefined();
		expect(pageTitleOf("/organizations/license/org_1")).toBe("Organizations");
		expect(pageTitleOf("/settings/user")).toBe("Account settings");
	});
});
