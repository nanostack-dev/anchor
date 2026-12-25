import { type Page, expect } from "playwright/test";
import type { ProductResponse } from "../../src/client";

export async function login(
	page: Page,
	account: { email: string; password: string },
) {
	await page.goto("/login");
	await page.getByLabel("Email", { exact: true }).fill(account.email);
	await page.getByLabel("Password", { exact: true }).fill(account.password);
	await page.getByRole("button", { name: "Log in", exact: true }).click();
	await expect(page).toHaveURL("http://127.0.0.1:3015/");
	await expect(
		page.getByRole("heading", { name: "Dashboard", exact: true }),
	).toBeVisible();
}

export async function revealAccountButton(page: Page, email: string) {
	const account = page.getByRole("button", {
		name: "Open account menu",
		exact: true,
	});
	await expect(account).toBeVisible();
	await account.click();
	await expect(page.getByRole("menu")).toContainText(email);
	await page.keyboard.press("Escape");
	return account;
}

export async function selectProduct(page: Page, product: ProductResponse) {
	await page.goto("/products");
	const switcher = page.getByRole("button", {
		name: /^Switch product, current:/,
	});
	await switcher.click();
	await page
		.getByRole("menuitemradio")
		.filter({ hasText: product.name })
		.click();
	await expect(switcher).toHaveAccessibleName(
		`Switch product, current: Platform, ${product.name}`,
	);
}

export async function searchTable(
	page: Page,
	placeholder: string,
	endpoint: string,
	term: string,
) {
	const response = page.waitForResponse((response) => {
		const request = response.request();
		return (
			request.method() === "POST" &&
			new URL(request.url()).pathname === endpoint &&
			request.postDataJSON()?.full_text_search === (term || undefined)
		);
	});
	await page.getByPlaceholder(placeholder, { exact: true }).fill(term);
	expect((await response).status()).toBe(200);
}

/** Pages through the 12 rows named after prefix, then sorts them by column. */
export async function expectPagingAndSort(
	page: Page,
	prefix: string,
	column: string,
	first: string,
) {
	const rows = page.getByRole("row").filter({ hasText: prefix });
	await expect(rows).toHaveCount(10);
	await page.getByRole("button", { name: "Next page", exact: true }).click();
	await expect(rows).toHaveCount(2);
	await page
		.getByRole("button", { name: "Previous page", exact: true })
		.click();
	await expect(rows).toHaveCount(10);
	await page
		.getByRole("columnheader", { name: column, exact: true })
		.getByRole("button")
		.click();
	await expect(rows.first()).toContainText(first);
}

export async function bulkDelete(page: Page, count: number) {
	await page.getByRole("button", { name: "Bulk actions", exact: true }).click();
	await page
		.getByRole("menuitem", { name: "Delete selected", exact: true })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Delete selected", exact: true })
		.click();
	await expect(
		page.getByText(`${count} succeeded. 0 failed.`, { exact: true }),
	).toBeVisible();
}
