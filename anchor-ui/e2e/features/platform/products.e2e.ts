import type { ProductResponse } from "../../../src/client";
import { expect, test } from "../../support/fixtures";
import { captureReviewCheckpoint } from "../../support/review";
import {
	bulkDelete,
	expectPagingAndSort,
	searchTable,
	selectProduct,
} from "../../support/ui";

// Covers: PRODUCTS, PRODUCT_EDIT
test(
	"product create validation, cancellation, edit, protection and persistence",
	{ tag: "@products" },
	async ({ page, world }, testInfo) => {
		const name = world.name("browser-create");
		let created: ProductResponse | undefined;
		try {
			await page.goto("/products");
			await page
				.getByRole("button", { name: "Create product", exact: true })
				.click();
			const dialog = page.getByRole("dialog");
			await expect(
				dialog.getByRole("button", { name: "Create product", exact: true }),
			).toBeDisabled();
			await dialog.getByLabel("Product name").fill("x");
			await expect(
				dialog.getByText("Product name must be at least 2 characters"),
			).toBeVisible();
			await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
			await expect(dialog).toHaveCount(0);
			await page
				.getByRole("button", { name: "Create product", exact: true })
				.click();
			await expect(dialog.getByLabel("Product name")).toHaveValue("");
			await dialog.getByLabel("Product name").fill(name);
			await dialog
				.getByLabel("Description (optional)", { exact: true })
				.fill("Created in the browser");
			await expect(dialog.getByLabel("Product name")).toHaveValue(name);
			await captureReviewCheckpoint(page, testInfo, "create-product-ready");
			const response = page.waitForResponse(
				(r) =>
					new URL(r.url()).pathname === "/v1/products" &&
					r.request().method() === "POST",
			);
			await dialog
				.getByRole("button", { name: "Create product", exact: true })
				.click();
			const result = await response;
			expect(result.status()).toBe(201);
			created = (await result.json()) as ProductResponse;
			await expect(dialog).toHaveCount(0);
			await searchTable(page, "Search products", "/v1/products/search", name);
			await page
				.getByRole("button", { name: `Actions for ${name}`, exact: true })
				.click();
			await page
				.getByRole("menuitem", { name: "Edit product", exact: true })
				.click();
			await expect(
				page.getByRole("heading", { name: "General", exact: true }),
			).toBeVisible();
			await page.getByLabel("Product name").fill(`${name}-edited`);
			await page
				.getByLabel("Description (optional)", { exact: true })
				.fill("Saved browser edit");
			await page.getByLabel("Organization API key prefix").fill("browser");
			await page
				.getByRole("switch", { name: "Protected product", exact: true })
				.check();
			await page
				.getByRole("button", { name: "Update product", exact: true })
				.click();
			await expect(page).toHaveURL(/\/products$/);
			await searchTable(
				page,
				"Search products",
				"/v1/products/search",
				`${name}-edited`,
			);
			await page
				.getByRole("button", {
					name: `Actions for ${name}-edited`,
					exact: true,
				})
				.click();
			await expect(
				page.getByRole("menuitem", { name: /^Delete product/ }),
			).toBeDisabled();
			await expect(
				page.getByRole("menuitem", { name: /^Delete product/ }),
			).toContainText("Turn off protection first");
			await page.keyboard.press("Escape");
			await page.goto(`/products/${created.id}/edit`);
			await expect(page.getByLabel("Product name")).toHaveValue(
				`${name}-edited`,
			);
			await expect(page.getByLabel("Organization API key prefix")).toHaveValue(
				"browser",
			);
			await expect(
				page.getByRole("switch", { name: "Protected product" }),
			).toBeChecked();
			const viewport = page.viewportSize();
			if (!viewport) throw new Error("Product header requires a viewport");
			const productSwitcher = page.getByRole("button", {
				name: /^Switch product, current:/,
			});
			await expect(productSwitcher).toBeVisible();
			await expect
				.poll(async () => {
					const box = await productSwitcher.boundingBox();
					return box ? Math.ceil(box.x + box.width) : Number.POSITIVE_INFINITY;
				})
				.toBeLessThanOrEqual(viewport.width);
			await captureReviewCheckpoint(page, testInfo, "saved-product-config");
			await page.getByRole("switch", { name: "Protected product" }).uncheck();
			await page
				.getByRole("button", { name: "Update product", exact: true })
				.click();
			await expect(page).toHaveURL(/\/products$/);
			await searchTable(
				page,
				"Search products",
				"/v1/products/search",
				`${name}-edited`,
			);
			await page
				.getByRole("button", {
					name: `Actions for ${name}-edited`,
					exact: true,
				})
				.click();
			await page
				.getByRole("menuitem", { name: "Delete product", exact: true })
				.click();
			await page
				.getByRole("alertdialog")
				.getByRole("button", { name: "Cancel", exact: true })
				.click();
			await expect(
				page.getByRole("row").filter({ hasText: `${name}-edited` }),
			).toBeVisible();
			await page
				.getByRole("button", {
					name: `Actions for ${name}-edited`,
					exact: true,
				})
				.click();
			await page
				.getByRole("menuitem", { name: "Delete product", exact: true })
				.click();
			const deletion = page.waitForResponse(
				(response) =>
					new URL(response.url()).pathname === `/v1/products/${created?.id}` &&
					response.request().method() === "DELETE",
			);
			await page
				.getByRole("alertdialog")
				.getByRole("button", { name: "Delete product", exact: true })
				.click();
			expect((await deletion).status()).toBe(204);
			await expect(
				page.getByRole("row").filter({ hasText: `${name}-edited` }),
			).toHaveCount(0);
			expect(
				(await world.api.context.get(`/v1/products/${created.id}`)).status(),
			).toBe(404);
		} finally {
			if (created) {
				const current = await world.api.context.get(
					`/v1/products/${created.id}`,
				);
				if (current.status() === 200)
					await world.api.put(`/v1/products/${created.id}`, {
						name: created.name,
						config: { protected: false },
					});
				await world.api.remove(`/v1/products/${created.id}`);
			}
		}
	},
);

test(
	"product selection persists and search, facets, pagination and bulk deletion stay scoped",
	{ tag: "@products" },
	async ({ page, world }) => {
		const prefix = world.name("table");
		const products: ProductResponse[] = [];
		try {
			for (let i = 0; i < 12; i++)
				products.push(
					await world.api.post<ProductResponse>("/v1/products", {
						name: `${prefix}-${String(i).padStart(2, "0")}`,
					}),
				);
			await selectProduct(page, world.product);
			await page.reload();
			await expect(
				page.getByRole("button", { name: /^Switch product, current:/ }),
			).toHaveAccessibleName(
				`Switch product, current: Platform, ${world.product.name}`,
			);
			await searchTable(page, "Search products", "/v1/products/search", prefix);
			await expectPagingAndSort(page, prefix, "Name", products[0].name);
			await page
				.getByRole("button", { name: "Name", exact: true })
				.filter({ has: page.getByText("Name", { exact: true }) })
				.first()
				.click();
			await page
				.getByRole("dialog", { name: "Filter by name", exact: true })
				.getByRole("checkbox", { name: products[0].name, exact: true })
				.check();
			await page.keyboard.press("Escape");
			await expect(
				page.getByRole("row").filter({ hasText: prefix }),
			).toHaveCount(1);
			await expect(page.getByText("1 total", { exact: true })).toBeVisible();
			await page
				.getByRole("button", { name: "Clear all", exact: true })
				.click();
			await expect(
				page.getByRole("row").filter({ hasText: prefix }),
			).toHaveCount(10);
			for (const product of products.slice(0, 2))
				await page
					.getByRole("row")
					.filter({ hasText: product.name })
					.getByRole("checkbox", { name: "Select row" })
					.check();
			await bulkDelete(page, 2);
			for (const product of products.slice(0, 2))
				expect(
					(await world.api.context.get(`/v1/products/${product.id}`)).status(),
				).toBe(404);
			await expect(
				page.getByRole("row").filter({ hasText: products[2].name }),
			).toBeVisible();
			await searchTable(
				page,
				"Search products",
				"/v1/products/search",
				`${prefix}-missing`,
			);
			await expect(
				page.getByText("No products match your search", { exact: true }),
			).toBeVisible();
			await searchTable(page, "Search products", "/v1/products/search", prefix);
			await expect(
				page.getByRole("row").filter({ hasText: prefix }),
			).toHaveCount(10);
		} finally {
			await Promise.all(
				products.map((product) =>
					world.api.remove(`/v1/products/${product.id}`),
				),
			);
		}
	},
);

// Covers: INDEX, SETTINGS_USER, SETTINGS_APP
test(
	"dashboard links reflect the selected product and settings expose their current placeholders",
	{ tag: "@shell" },
	async ({ page, world }) => {
		await selectProduct(page, world.product);
		await page.goto("/");
		await expect(
			page.getByText(`Current product · ${world.product.name}`, {
				exact: true,
			}),
		).toBeVisible();
		await page
			.getByRole("link", { name: "Products: view all", exact: true })
			.click();
		await expect(page).toHaveURL(/\/products$/);
		for (const [route, title] of [
			["/settings/user", "Account settings"],
			["/settings/app", "App settings"],
		]) {
			await page.goto(route);
			await expect(
				page.getByRole("heading", { name: title, exact: true }),
			).toBeVisible();
			await expect(
				page.getByText("Settings are coming soon", { exact: true }),
			).toBeVisible();
		}
	},
);

// Covers: PRODUCT_EDIT
test(
	"a product that does not exist and a product that failed to load are told apart",
	{ tag: "@products" },
	async ({ page, world }) => {
		await page.goto("/products/WRONG/edit");
		await expect(
			page.getByText("Product not found", { exact: true }),
		).toBeVisible();
		await page.getByRole("link", { name: "All products", exact: true }).click();
		await expect(page).toHaveURL(/\/products$/);

		const product = `**${world.productPath}`;
		await page.route(product, (route) => route.fulfill({ status: 503 }));
		await page.goto(`/products/${world.product.id}/edit`);
		await expect(
			page.getByText("The product did not load", { exact: true }),
		).toBeVisible({ timeout: 15_000 });
		await expect(
			page.getByText("Product not found", { exact: true }),
		).toHaveCount(0);
		await page.unroute(product);
		await page.getByRole("button", { name: "Try again", exact: true }).click();
		await expect(page.getByLabel("Product name")).toHaveValue(
			world.product.name,
		);
	},
);

// Covers: PRODUCT_EDIT
test(
	"a changed product name reaches the switcher without a reload",
	{ tag: "@products" },
	async ({ page, world }) => {
		await selectProduct(page, world.product);
		await page.goto(`/products/${world.product.id}/edit`);
		const name = world.name("renamed");
		await page.getByLabel("Product name").fill(name);
		await page
			.getByRole("button", { name: "Update product", exact: true })
			.click();
		await expect(
			page.getByRole("region", { name: "Notifications" }),
		).toContainText("Product updated");
		await expect(
			page.getByRole("button", {
				name: `Switch product, current: Platform, ${name}`,
				exact: true,
			}),
		).toBeVisible();
	},
);

// Covers: PRODUCTS, ORGANIZATIONS, SETTINGS_USER, SETTINGS_APP
test(
	"a menu of the top bar closes when its link opens a page",
	{ tag: "@products" },
	async ({ page, world }) => {
		await selectProduct(page, world.product);
		await page.goto("/organizations");
		const menu = page.getByRole("menu");
		await page
			.getByRole("button", { name: /^Switch product, current:/ })
			.click();
		await page
			.getByRole("menuitem", { name: "All products", exact: true })
			.click();
		await expect(
			page.getByRole("heading", { name: "Products", exact: true }),
		).toBeVisible();
		await expect(menu).toHaveCount(0);
		for (const name of ["Account settings", "App settings"]) {
			await page
				.getByRole("button", { name: "Open account menu", exact: true })
				.click();
			await page.getByRole("menuitem", { name, exact: true }).click();
			await expect(
				page.getByRole("heading", { name, exact: true }),
			).toBeVisible();
			await expect(menu).toHaveCount(0);
		}
	},
);

// Covers: PRODUCT_EDIT
test(
	"a refused organization key prefix says which characters are allowed",
	{ tag: "@products" },
	async ({ page, world }) => {
		await page.goto(`/products/${world.product.id}/edit`);
		const prefix = page.getByLabel("Organization API key prefix");
		await prefix.fill("Bad Prefix");
		await expect(
			page.getByText(
				/^Use 2 to 32 lowercase letters, digits and underscores\./,
			),
		).toBeVisible();
		await expect(page.getByText("Invalid input")).toHaveCount(0);
		const save = page.getByRole("button", {
			name: "Update product",
			exact: true,
		});
		await expect(save).toBeDisabled();
		await prefix.fill("good_prefix2");
		await expect(save).toBeEnabled();
	},
);

// Covers: PRODUCT_EDIT, PRODUCT_INTEGRATION_CLERK
test(
	"an unsaved edit stays with its product when the person goes back to another one",
	{ tag: "@products" },
	async ({ page, world }) => {
		const other = await world.api.post<ProductResponse>("/v1/products", {
			name: world.name("other-product"),
			config: { organization_api_keys: { prefix: "other" } },
		});
		try {
			for (const product of [world.product, other])
				await world.api.post(`/v1/products/${product.id}/integrations`, {
					provider_type: "CLERK",
				});
			const switcher = page.getByRole("button", {
				name: /^Switch product, current:/,
			});
			const switchTo = async (product: ProductResponse) => {
				await switcher.click();
				await page
					.getByRole("menuitemradio")
					.filter({ hasText: product.name })
					.click();
				await expect(switcher).toHaveAccessibleName(new RegExp(product.name));
			};
			await selectProduct(page, world.product);
			await page.goto(`/products/${world.product.id}/edit`);
			const name = page.getByLabel("Product name");
			await expect(name).toHaveValue(world.product.name);
			await switchTo(other);
			await expect(page).toHaveURL(`/products/${other.id}/edit`);
			await expect(name).toHaveValue(other.name);
			await name.fill(`${other.name}-unsaved`);
			await page.goBack();
			await expect(page).toHaveURL(`/products/${world.product.id}/edit`);
			await expect(name).toHaveValue(world.product.name);

			await selectProduct(page, world.product);
			await page.goto(`/platform/${world.product.id}/integration-clerk`);
			const secret = page.getByLabel("Webhook secret", { exact: true });
			await expect(secret).toBeVisible();
			await switchTo(other);
			await expect(page).toHaveURL(`/platform/${other.id}/integrations`);
			await page.getByRole("link", { name: /Clerk/ }).first().click();
			await expect(page).toHaveURL(`/platform/${other.id}/integration-clerk`);
			await secret.fill("whsec_b3RoZXI=");
			await page.evaluate(() => history.go(-2));
			await expect(page).toHaveURL(
				`/platform/${world.product.id}/integration-clerk`,
			);
			await expect(secret).toHaveValue("");
			await expect(
				page.getByRole("button", { name: "Reset", exact: true }),
			).toBeDisabled();
		} finally {
			await world.api.remove(`/v1/products/${other.id}`);
		}
	},
);

// Covers: INDEX
test(
	"the Dashboard does not show a number or a list that failed to load",
	{ tag: "@products" },
	async ({ page, world }) => {
		await selectProduct(page, world.product);
		const failing = [
			`**${world.productPath}/organizations/search`,
			"**/v1/platform-users/search",
		];
		for (const address of failing)
			await page.route(address, (route) => route.fulfill({ status: 503 }));
		await page.goto("/");
		const organizations = page.getByRole("link", {
			name: "Organizations: view all",
			exact: true,
		});
		await expect(organizations).toContainText("Did not load", {
			timeout: 15_000,
		});
		await expect(organizations).not.toContainText("0");
		await expect(
			page.getByText("The platform users did not load", { exact: true }),
		).toBeVisible();
		await expect(page.getByText("No platform users yet.")).toHaveCount(0);
		for (const address of failing) await page.unroute(address);
		await page.getByRole("button", { name: "Try again", exact: true }).click();
		await expect(organizations).toContainText("0");
	},
);
