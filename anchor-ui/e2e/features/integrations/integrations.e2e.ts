import type {
	IntegrationInstanceResponse,
	ProductResponse,
} from "../../../src/client";
import { expect, test } from "../../support/fixtures";
import { captureReviewCheckpoint } from "../../support/review";
import { selectProduct } from "../../support/ui";
import {
	eventReceiver,
	fillSMTP,
	integrations,
	signature,
	webhookSecret,
} from "./helpers";

// Covers: PLATFORM_INTEGRATIONS, INTEGRATION_CLERK, PRODUCT_INTEGRATIONS
test("legacy integration routes redirect to the selected product", async ({
	page,
	world,
}) => {
	await selectProduct(page, world.product);
	await page.goto("/platform/integrations");
	await expect(page).toHaveURL(`/platform/${world.product.id}/integrations`);
	await expect(page.getByText("SMTP email", { exact: true })).toBeVisible();
	await page.goto("/platform/integration-clerk");
	await expect(page).toHaveURL(
		`/platform/${world.product.id}/integration-clerk`,
	);
	await expect(
		page.getByRole("button", { name: "Create Clerk instance", exact: true }),
	).toBeVisible();
});

// Covers: PRODUCT_INTEGRATION_CLERK
test("Clerk setup preserves its secret through pause, reset, resume and signed ingestion", async ({
	page,
	world,
}) => {
	await selectProduct(page, world.product);
	await page.goto(`/platform/${world.product.id}/integration-clerk`);
	await page
		.getByRole("button", { name: "Create Clerk instance", exact: true })
		.click();
	const secret = webhookSecret();
	await page.getByLabel("Webhook secret", { exact: true }).fill(secret);
	await page
		.getByRole("button", { name: "Update configuration", exact: true })
		.click();
	await expect(
		page.getByRole("button", { name: "Update configuration", exact: true }),
	).toBeDisabled();
	await expect(
		page.getByLabel("Clerk API key (optional)", { exact: true }),
	).toHaveValue("");
	await page.getByRole("switch", { name: "Enabled", exact: true }).uncheck();
	await page.getByRole("button", { name: "Reset", exact: true }).click();
	await expect(
		page.getByRole("switch", { name: "Enabled", exact: true }),
	).toBeChecked();
	await page.getByRole("switch", { name: "Enabled", exact: true }).uncheck();
	await page
		.getByRole("button", { name: "Update configuration", exact: true })
		.click();
	await expect
		.poll(async () => (await integrations(world))[0]?.is_enabled)
		.toBe(false);
	await page.reload();
	await expect(
		page.getByRole("switch", { name: "Enabled", exact: true }),
	).not.toBeChecked();
	await page.getByRole("switch", { name: "Enabled", exact: true }).check();
	await page
		.getByRole("button", { name: "Update configuration", exact: true })
		.click();
	await expect
		.poll(async () => (await integrations(world))[0]?.status)
		.toBe("ACTIVE");
	const email = `${world.name("clerk-user")}@example.test`;
	const productClient = await world.productAPI();
	const body = JSON.stringify({
		type: "user.created",
		object: "event",
		data: {
			id: world.name("user"),
			object: "user",
			first_name: "Clerk",
			last_name: "Browser",
			primary_email_address_id: "email_1",
			email_addresses: [{ id: "email_1", email_address: email }],
		},
	});
	const id = world.name("msg");
	const timestamp = String(Math.floor(Date.now() / 1000));
	const invalid = await world.api.context.post(
		`${world.productPath}/integrations/webhooks/CLERK`,
		{
			data: body,
			headers: {
				"Content-Type": "application/json",
				"svix-id": world.name("invalid-msg"),
				"svix-timestamp": timestamp,
				"svix-signature": "v1,invalid",
			},
		},
	);
	expect(invalid.status()).toBe(401);
	const response = await world.api.context.post(
		`${world.productPath}/integrations/webhooks/CLERK`,
		{
			data: body,
			headers: {
				"Content-Type": "application/json",
				"svix-id": id,
				"svix-timestamp": timestamp,
				"svix-signature": signature(secret, id, timestamp, body),
			},
		},
	);
	expect(response.status(), await response.text()).toBe(200);
	await expect
		.poll(
			async () => {
				const result = await productClient.post<{ items: { email: string }[] }>(
					`${world.productPath}/product-users/search`,
					{ pagination: { limit: 20, offset: 0 } },
					200,
				);
				return result.items.some((user) => user.email === email);
			},
			{ timeout: 10_000 },
		)
		.toBe(true);
	await page.goto("/products/users");
	await expect(
		page.getByRole("row", { name: new RegExp(email) }),
	).toBeVisible();
	await page.goto(`/platform/${world.product.id}/integration-clerk`);
	await expect(
		page.getByText(/user created|webhook received|event processed/i).first(),
	).toBeVisible();
	await page
		.getByRole("button", { name: "Delete instance", exact: true })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Delete instance", exact: true })
		.click();
	await expect(
		page.getByText("No Clerk instance configured", { exact: true }),
	).toBeVisible();
	await expect.poll(async () => (await integrations(world)).length).toBe(0);
});

// Covers: PRODUCT_INTEGRATION_CLERK
test("Clerk edits made right after a save survive a slow reload", async ({
	page,
	world,
}) => {
	const integrationsPath = `${world.productPath}/integrations`;
	let releaseReload!: () => void;
	const release = new Promise<void>((resolve) => {
		releaseReload = resolve;
	});
	let saved = false;
	await page.route(`**${integrationsPath}`, async (route) => {
		if (saved && route.request().method() === "GET") await release;
		await route.continue();
	});
	try {
		await selectProduct(page, world.product);
		await page.goto(`/platform/${world.product.id}/integration-clerk`);
		await page
			.getByRole("button", { name: "Create Clerk instance", exact: true })
			.click();
		const secret = page.getByLabel("Webhook secret", { exact: true });
		await secret.fill(webhookSecret());
		const enabled = page.getByRole("switch", { name: "Enabled", exact: true });
		const reset = page.getByRole("button", { name: "Reset", exact: true });
		const update = page.getByRole("button", {
			name: "Update configuration",
			exact: true,
		});
		saved = true;
		const reload = page.waitForRequest(
			(request) =>
				request.method() === "GET" &&
				new URL(request.url()).pathname === integrationsPath,
		);
		await update.click();
		const reloadRequest = await reload;
		await enabled.uncheck();
		releaseReload();
		await (await reloadRequest.response())?.finished();
		await expect(page.getByText(/Current secret: /)).toBeVisible();
		await expect(secret).toHaveValue("");
		await expect(enabled).not.toBeChecked();
		await expect(reset).toBeEnabled();
		await update.click();
		await expect
			.poll(async () => (await integrations(world))[0]?.is_enabled)
			.toBe(false);
		await expect(reset).toBeDisabled();
		await page.reload();
		await expect(enabled).not.toBeChecked();
	} finally {
		releaseReload();
		await page.unrouteAll({ behavior: "ignoreErrors" });
	}
});

// Covers: PRODUCT_INTEGRATION_CLERK
test("Clerk audit activity loads older entries beyond the first fifty", async ({
	page,
	world,
}, testInfo) => {
	const instance = await world.api.post<IntegrationInstanceResponse>(
		`${world.productPath}/integrations`,
		{ provider_type: "CLERK" },
	);
	for (let index = 0; index < 51; index += 1)
		await world.api.put(`${world.productPath}/integrations/${instance.id}`, {
			is_enabled: true,
		});
	await selectProduct(page, world.product);
	await page.goto(`/platform/${world.product.id}/integration-clerk`);
	const updated = page.getByText("Config updated", { exact: true });
	const created = page.getByText("Integration created", { exact: true });
	const loadOlder = page.getByRole("button", {
		name: "Load older activity",
		exact: true,
	});
	await expect(updated).toHaveCount(50);
	await expect(created).toHaveCount(0);
	await expect(
		page.getByText("Showing 50 of 52", { exact: true }),
	).toBeVisible();
	await loadOlder.scrollIntoViewIfNeeded();
	await captureReviewCheckpoint(page, testInfo, "audit-first-page");
	const auditSearch = `**${world.productPath}/integrations/${instance.id}/audit-logs/search`;
	await page.route(auditSearch, (route) =>
		route.request().postDataJSON()?.pagination?.cursor
			? route.abort("failed")
			: route.continue(),
	);
	await loadOlder.click();
	await expect(
		page.getByText("Couldn’t load older activity. Try again.", {
			exact: true,
		}),
	).toBeVisible();
	await expect(updated).toHaveCount(50);
	await captureReviewCheckpoint(page, testInfo, "audit-older-failed");
	await page.unroute(auditSearch);
	await loadOlder.click();
	await expect(created).toBeVisible();
	await expect(updated).toHaveCount(51);
	await expect(loadOlder).toHaveCount(0);
	await created.scrollIntoViewIfNeeded();
	await captureReviewCheckpoint(page, testInfo, "audit-all-loaded");
});

// Covers: PRODUCT_INTEGRATION_SMTP
test("SMTP settings validate, connect to Mailpit, preserve blank passwords and persist pause", async ({
	page,
	world,
}) => {
	await page.goto(`/platform/${world.product.id}/integration-smtp`);
	await page
		.getByRole("button", { name: "Create SMTP integration", exact: true })
		.click();
	await expect(
		page.getByText("Host is required", { exact: true }),
	).toBeVisible();
	await fillSMTP(page, world);
	await page
		.getByRole("button", { name: "Create SMTP integration", exact: true })
		.click();
	await expect(
		page.getByRole("button", { name: "Delete integration", exact: true }),
	).toBeVisible();
	await expect
		.poll(async () => (await integrations(world))[0]?.status)
		.toBe("ACTIVE");
	await expect(
		page.getByLabel("Password (optional)", { exact: true }),
	).toHaveValue("");
	await page
		.getByLabel("From name (optional)", { exact: true })
		.fill("Updated E2E Sender");
	await page
		.getByRole("button", { name: "Update configuration", exact: true })
		.click();
	await expect(
		page.getByText("Configuration updated.", { exact: true }),
	).toBeVisible();
	await page.reload();
	await expect(
		page.getByLabel("From name (optional)", { exact: true }),
	).toHaveValue("Updated E2E Sender");
	await expect(
		page.getByLabel("Password (optional)", { exact: true }),
	).toHaveValue("");
	await page.getByRole("switch", { name: "Enabled", exact: true }).uncheck();
	await page
		.getByRole("button", { name: "Update configuration", exact: true })
		.click();
	await expect
		.poll(async () => (await integrations(world))[0]?.is_enabled)
		.toBe(false);
	await page.reload();
	await expect(
		page.getByRole("switch", { name: "Enabled", exact: true }),
	).not.toBeChecked();
	await page.getByRole("switch", { name: "Enabled", exact: true }).check();
	await page
		.getByRole("button", { name: "Update configuration", exact: true })
		.click();
	await expect
		.poll(async () => (await integrations(world))[0]?.is_enabled)
		.toBe(true);
	await page
		.getByRole("button", { name: "Delete integration", exact: true })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Cancel", exact: true })
		.click();
	await expect(
		page.getByRole("button", { name: "Delete integration", exact: true }),
	).toBeVisible();
	await page
		.getByRole("button", { name: "Delete integration", exact: true })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	await expect(
		page.getByRole("button", { name: "Create SMTP integration", exact: true }),
	).toBeVisible();
});

// Covers: PRODUCT_EVENTS
test("event subscriptions filter, persist and deliver a verifiable signed webhook", async ({
	page,
	world,
}) => {
	const productClient = await world.productAPI();
	const receiver = await eventReceiver();
	try {
		await selectProduct(page, world.product);
		await page.goto("/products/events");
		const filter = page.getByPlaceholder(
			"Filter events by name, code, or description...",
		);
		await expect(
			page.getByRole("checkbox", { name: /organization\.created/ }),
		).toBeVisible();
		await page.getByRole("button", { name: /^Integrations \(/ }).click();
		await expect(
			page.getByRole("checkbox", { name: /organization\.created/ }),
		).toHaveCount(0);
		await page.getByRole("button", { name: /^Internal \(/ }).click();
		await filter.fill("does-not-exist");
		await expect(
			page.getByText("No events found", { exact: true }),
		).toBeVisible();
		await filter.fill("organization.created");
		await page
			.getByRole("button", { name: "Deselect all", exact: true })
			.click();
		await page.getByRole("checkbox", { name: /organization\.created/ }).check();
		await page
			.getByLabel("Event endpoint URL", { exact: true })
			.fill(receiver.url);
		const updateResponse = page.waitForResponse(
			(response) =>
				response.request().method() === "PUT" &&
				new URL(response.url()).pathname === world.productPath,
		);
		await page
			.getByRole("button", { name: "Save endpoint", exact: true })
			.click();
		const updated = (await (await updateResponse).json()) as ProductResponse;
		const secret = updated.config.events?.signing_secret;
		expect(secret).toMatch(/^whsec_/);
		await expect(
			page.getByText("New signing secret minted", { exact: true }),
		).toBeVisible();
		const secretToast = page.getByRole("dialog", {
			name: "Store the event signing secret now. It is not shown again.",
			exact: true,
		});
		await expect(secretToast).toBeVisible();
		// Base UI hides Dismiss from assistive tech until the stack expands.
		// Hovering the notification expands it, as it does for a person.
		await secretToast.hover();
		await secretToast
			.getByRole("button", { name: "Dismiss", exact: true })
			.press("Enter");
		await expect(secretToast).toHaveCount(0);
		await page
			.getByLabel("Event endpoint URL", { exact: true })
			.fill(`${receiver.url}/discard`);
		await page.getByRole("button", { name: "Discard", exact: true }).click();
		await expect(
			page.getByLabel("Event endpoint URL", { exact: true }),
		).toHaveValue(receiver.url);
		await page.reload();
		await expect(
			page.getByLabel("Event endpoint URL", { exact: true }),
		).toHaveValue(receiver.url);
		await expect(
			page.getByRole("checkbox", { name: /organization\.created/ }),
		).toBeChecked();
		await expect(
			page.getByText("New signing secret minted", { exact: true }),
		).toHaveCount(0);
		await productClient.post(`${world.productPath}/organizations`, {
			name: world.name("event-org"),
		});
		await expect
			.poll(() => receiver.deliveries.length, { timeout: 10_000 })
			.toBe(1);
		const delivery = receiver.deliveries[0];
		expect(JSON.parse(delivery.body).type).toBe("organization.created");
		expect(delivery.headers["webhook-signature"]).toBe(
			signature(
				secret ?? "",
				String(delivery.headers["webhook-id"]),
				String(delivery.headers["webhook-timestamp"]),
				delivery.body,
			),
		);
		await page.getByLabel("Event endpoint URL", { exact: true }).fill("");
		await page
			.getByRole("button", { name: "Save endpoint", exact: true })
			.click();
		await expect
			.poll(
				async () =>
					(await world.api.get<ProductResponse>(world.productPath)).config
						.events?.endpoint_url ?? "",
			)
			.toBe("");
		await page.reload();
		await expect(
			page.getByLabel("Event endpoint URL", { exact: true }),
		).toHaveValue("");
	} finally {
		await receiver.close();
	}
});

// Covers: PRODUCT_INTEGRATION_SMTP, PRODUCT_INTEGRATION_CLERK
test("integrations that failed to load are not shown as missing", async ({
	page,
	world,
}) => {
	const list = `**${world.productPath}/integrations`;
	await page.route(list, (route) => route.fulfill({ status: 503 }));
	for (const [address, setUp] of [
		["integration-smtp", "Create SMTP integration"],
		["integration-clerk", "Create Clerk instance"],
	]) {
		await page.goto(`/platform/${world.product.id}/${address}`);
		await expect(
			page.getByText("The integrations did not load", { exact: true }),
		).toBeVisible({ timeout: 15_000 });
		await expect(
			page.getByRole("button", { name: setUp, exact: true }),
		).toHaveCount(0);
		await expect(page.getByText("Not configured")).toHaveCount(0);
	}
	await page.unroute(list);
	await page.getByRole("button", { name: "Try again", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Create Clerk instance", exact: true }),
	).toBeVisible();
});
