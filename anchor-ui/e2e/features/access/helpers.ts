import type { Page } from "playwright/test";
import type {
	ProductOrganizationResponse,
	ProductResourcePermissionResponse,
	ProductResourceTypeTreeItem,
	ProductResourceTypeTreeResponse,
	ProductRoleResponse,
	ProductUserResponse,
} from "../../../src/client";
import { type World, expect } from "../../support/fixtures";

export const paths = {
	resourceTypes: "/products/resources/types",
	permissions: "/products/resources/permissions",
	roles: "/products/resources/roles",
};

export const row = (page: Page, name: string) =>
	page.getByRole("row").filter({ has: page.getByText(name, { exact: true }) });

/** Opens a row's actions menu and runs one of its items. */
export async function rowAction(page: Page, name: string, action: string) {
	await row(page, name)
		.getByRole("button", { name: `Actions for ${name}`, exact: true })
		.click();
	await page.getByRole("menuitem", { name: action, exact: true }).click();
}

export async function permission(world: World, prefix = "document:read") {
	return world.api.post<ProductResourcePermissionResponse>(
		`${world.productPath}/resource-permissions`,
		{
			name: world.name(prefix),
			description: "Read the test document",
			resource_type: "organization",
		},
	);
}

export async function role(
	world: World,
	permissions: string[] = [],
	prefix = "Test role",
) {
	return world.api.post<ProductRoleResponse>(`${world.productPath}/roles`, {
		name: world.name(prefix),
		description: "Browser fixture role",
		resource_type: "organization",
		permissions,
	});
}

export async function organization(world: World, prefix = "Test organization") {
	return (await world.productAPI()).post<ProductOrganizationResponse>(
		`${world.productPath}/organizations`,
		{ name: world.name(prefix), description: "Browser fixture organization" },
	);
}

export async function user(world: World, prefix = "member", status = "active") {
	const name = world.name("Product member");
	const created = await (await world.productAPI()).post<ProductUserResponse>(
		`${world.productPath}/product-users`,
		{
			email: `${world.name(prefix)}@example.test`,
			name,
			status,
		},
	);
	expect(created.name).toBe(name);
	return { ...created, name };
}

export async function selectOrganization(page: Page, name: string) {
	await page
		.getByRole("combobox", { name: "Organization", exact: true })
		.click();
	await page.getByRole("option", { name, exact: true }).click();
}

/**
 * Picks one value of a table filter. A multi-value filter opens a popover
 * dialog titled by the filter's placeholder ("Filter by status"); a
 * single-value filter opens a menu of radio items.
 */
export async function facet(
	page: Page,
	name: string,
	value: string,
	title = `Filter by ${name.toLowerCase()}`,
) {
	await page.getByRole("button", { name, exact: true }).first().click();
	const checkbox = page
		.getByRole("dialog", { name: title, exact: true })
		.getByRole("checkbox", { name: value, exact: true });
	const radio = page.getByRole("menuitemradio", { name: value, exact: true });
	await expect(checkbox.or(radio)).toBeVisible();
	if (await radio.isVisible()) {
		await radio.click();
		return;
	}
	await checkbox.check();
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog", { name: title })).toHaveCount(0);
}

export async function bulkDelete(page: Page, names: string[]) {
	for (const name of names)
		await row(page, name).getByRole("checkbox", { name: "Select row" }).check();
	await page.getByRole("button", { name: "Bulk actions", exact: true }).click();
	await page
		.getByRole("menuitem", { name: "Delete selected", exact: true })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Delete selected", exact: true })
		.click();
	await expect(
		page.getByText(`${names.length} succeeded. 0 failed.`, { exact: true }),
	).toBeVisible();
	for (const name of names) await expect(row(page, name)).toHaveCount(0);
}

export async function resourceTypeTree(
	world: World,
	resourceTypes: ProductResourceTypeTreeItem[],
) {
	return world.api.put<ProductResourceTypeTreeResponse>(
		`${world.productPath}/resource-types`,
		{ resource_types: resourceTypes },
	);
}

export async function scopedPermission(
	world: World,
	resourceType: string,
	prefix: string,
) {
	return world.api.post<ProductResourcePermissionResponse>(
		`${world.productPath}/resource-permissions`,
		{
			name: world.name(prefix),
			description: "Browser fixture permission",
			resource_type: resourceType,
		},
	);
}

export async function scopedRole(
	world: World,
	resourceType: string,
	permissions: string[],
	prefix: string,
) {
	return world.api.post<ProductRoleResponse>(`${world.productPath}/roles`, {
		name: world.name(prefix),
		description: "Browser fixture role",
		resource_type: resourceType,
		permissions,
	});
}
