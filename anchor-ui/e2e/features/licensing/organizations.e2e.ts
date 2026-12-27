import {
	LicenseFieldType,
	type LicenseTemplateResponse,
	type OrganizationLicenseResponse,
	type ProductResponse,
	UsageShape,
} from "../../../src/client";
import { expect, test } from "../../support/fixtures";
import { captureReviewCheckpoint } from "../../support/review";
import {
	adjustLicense,
	chooseOption,
	createOrganization,
	createTemplate,
	declareSchema,
	licensePath,
	openLicensing,
	values,
} from "./helpers";

// Covers: ORGANIZATION_LICENSE, ORGANIZATION_LICENSE_DETAIL
test("organization license search distinguishes matched, customized and unlicensed customers and missing records", async ({
	page,
	world,
}) => {
	await declareSchema(world);
	const template = await createTemplate(world);
	const matching = await createOrganization(world, template, "matching");
	const customized = await createOrganization(world, template, "customized");
	const unlicensed = await createOrganization(world, undefined, "unlicensed");
	await adjustLicense(world, customized, { max_flows: 25 });
	await openLicensing(page, world, "/organizations/license");
	await expect(
		page.getByRole("row").filter({ hasText: matching.name }),
	).toContainText("Matches");
	await expect(
		page.getByRole("row").filter({ hasText: customized.name }),
	).toContainText("1 custom field");
	await expect(
		page.getByRole("row").filter({ hasText: unlicensed.name }),
	).toContainText("No license");
	await page
		.getByRole("textbox", { name: "Search organizations", exact: true })
		.fill(unlicensed.name);
	await expect(
		page.getByRole("row").filter({ hasText: matching.name }),
	).toHaveCount(0);
	await page
		.getByRole("row")
		.filter({ hasText: unlicensed.name })
		.getByRole("button", {
			name: `Actions for ${unlicensed.name}`,
			exact: true,
		})
		.click();
	await page
		.getByRole("menuitem", { name: "View license", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: unlicensed.name, exact: true }),
	).toBeVisible();
	await expect(
		page.getByText("This organization is not on a tier yet.", { exact: false }),
	).toBeVisible();
	await expect(
		page.getByRole("region", { name: "Limits", exact: true }),
	).toHaveCount(0);
	await page.goto("/organizations/license/missing-organization");
	await expect(
		page.getByText("No such organization", { exact: true }),
	).toBeVisible();
	await page.getByRole("link", { name: "All licenses", exact: true }).click();
	await page.getByRole("button", { name: "Tier", exact: true }).click();
	await page
		.getByRole("dialog", { name: "Filter by tier", exact: true })
		.getByRole("checkbox", { name: "Unlicensed", exact: true })
		.check();
	await page.keyboard.press("Escape");
	await expect(
		page.getByRole("row").filter({ hasText: unlicensed.name }),
	).toBeVisible();
	await expect(
		page.getByRole("row").filter({ hasText: matching.name }),
	).toHaveCount(0);
});

// Covers: ORGANIZATION_LICENSE_DETAIL
test("limits show every usage state fullest first, with a linkable history for each retained time range", async ({
	page,
	world,
}, testInfo) => {
	await declareSchema(world, [
		{
			name: "within",
			type: LicenseFieldType.LIMIT,
			usage_shape: UsageShape.GAUGE,
		},
		{ name: "at", type: LicenseFieldType.LIMIT, usage_shape: UsageShape.GAUGE },
		{
			name: "exceeded",
			type: LicenseFieldType.LIMIT,
			usage_shape: UsageShape.WINDOWED_COUNTER,
		},
		{
			name: "never",
			type: LicenseFieldType.LIMIT,
			usage_shape: UsageShape.GAUGE,
		},
	]);
	const template = await world.api.post<LicenseTemplateResponse>(
		`${world.productPath}/licensing/templates`,
		{
			name: world.name("usage-tier"),
			values: { within: 10, at: 10, exceeded: 10, never: 10 },
		},
	);
	const organization = await createOrganization(world, template);
	const productAPI = await world.productAPI();
	await productAPI.post(`${licensePath(world, organization)}/usage`, {
		key: "within",
		value: 5,
	});
	await productAPI.post(`${licensePath(world, organization)}/usage`, {
		key: "at",
		value: 10,
	});
	await productAPI.post(`${licensePath(world, organization)}/usage`, {
		key: "exceeded",
		value: 12,
		from: new Date(Date.now() - 60_000).toISOString(),
		to: new Date(Date.now() + 60_000).toISOString(),
	});
	await openLicensing(page, world, `/organizations/license/${organization.id}`);
	const limits = page.getByRole("region", { name: "Limits", exact: true });
	await expect(limits.getByRole("heading", { level: 3 })).toHaveText([
		"Exceeded",
		"At",
		"Within",
		"Never",
	]);
	await expect(limits).toContainText("2 of 4 limits are used up or nearly so.");
	await expect(
		limits.getByText("12 used, 2 over", { exact: true }),
	).toBeVisible();
	await expect(
		limits.getByText("10 used, none left", { exact: true }),
	).toBeVisible();
	await expect(
		limits.getByText("5 used, 5 left", { exact: true }),
	).toBeVisible();
	await expect(
		limits.getByText("No usage reported", { exact: true }),
	).toBeVisible();
	await captureReviewCheckpoint(page, testInfo, "license-every-usage-state");
	await page
		.getByRole("button", { name: "Usage history for Never", exact: true })
		.click();
	const neverHistory = page.getByRole("region", {
		name: "Never usage history",
		exact: true,
	});
	await expect(
		neverHistory.getByText("Nothing reported in this range", { exact: true }),
	).toBeVisible();
	await expect(page).toHaveURL(
		(url) => url.searchParams.get("field") === "never",
	);
	await page.reload();
	await expect(
		neverHistory.getByText("Nothing reported in this range", { exact: true }),
	).toBeVisible();
	await page.goto(
		`/organizations/license/${organization.id}/usage?field=within`,
	);
	await expect(page).toHaveURL(
		new RegExp(`/organizations/license/${organization.id}/?\\?field=within$`),
	);
	await expect(neverHistory).toHaveCount(0);
	const withinHistory = page.getByRole("region", {
		name: "Within usage history",
		exact: true,
	});
	await expect(withinHistory).toContainText("Latest report");
	for (const range of [
		{ label: "Last 24h", granularity: "MINUTE" },
		{ label: "Last 7 days", granularity: "HOUR" },
		{ label: "Last 30 days", granularity: "DAY" },
		{ label: "Last 90 days", granularity: "DAY" },
	]) {
		const response = page.waitForResponse((candidate) => {
			const url = new URL(candidate.url());
			return (
				url.pathname.endsWith(
					`/organizations/${organization.id}/license/usage/series`,
				) &&
				url.searchParams.get("key") === "within" &&
				url.searchParams.get("granularity") === range.granularity &&
				candidate.request().method() === "GET"
			);
		});
		await page
			.getByRole("group", { name: "Time range", exact: true })
			.getByRole("button", { name: range.label, exact: true })
			.click();
		expect((await response).status()).toBe(200);
		await expect(
			page
				.getByRole("group", { name: "Time range", exact: true })
				.getByRole("button", { name: range.label, exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(
			withinHistory.getByRole("application", {
				name: "Within usage",
				exact: true,
			}),
		).toBeVisible();
	}
	await captureReviewCheckpoint(page, testInfo, "license-usage-history");
});

// Covers: ORGANIZATION_LICENSE, ORGANIZATION_LICENSE_DETAIL
test("license edits validate, survive a refused save, persist only what changed, can be undone and reset to the tier", async ({
	page,
	world,
}, testInfo) => {
	await declareSchema(world);
	const template = await createTemplate(world);
	const organization = await createOrganization(world, template);
	const readLicense = () =>
		world.api.get<OrganizationLicenseResponse>(
			licensePath(world, organization),
		);
	const nextSave = () =>
		page.waitForResponse(
			(response) =>
				response.request().method() === "PATCH" &&
				response.url().endsWith(`/organizations/${organization.id}/license`),
		);
	await openLicensing(page, world, `/organizations/license/${organization.id}`);
	const flows = page.getByRole("textbox", { name: "Flows limit", exact: true });
	const unsaved = page.getByRole("region", {
		name: "Unsaved changes",
		exact: true,
	});
	await expect(flows).toHaveValue("10");
	await expect(unsaved).toHaveCount(0);

	await flows.fill("25");
	await expect(unsaved).toContainText("Flows");
	await unsaved.getByRole("button", { name: "Discard", exact: true }).click();
	await expect(flows).toHaveValue("10");
	await expect(unsaved).toHaveCount(0);

	await flows.fill("1001");
	await expect(
		page.getByText("Enter a number from 0 to 1,000.", { exact: true }),
	).toBeVisible();
	await unsaved
		.getByRole("button", { name: "Save 1 change", exact: true })
		.click();
	await expect(flows).toBeFocused();
	expect((await readLicense()).values).toEqual(values);

	await flows.fill("25");
	const webhookURL = page.getByRole("textbox", {
		name: "Webhook URL",
		exact: true,
	});
	await webhookURL.fill("http://insecure.example.test");
	const refused = nextSave();
	await unsaved
		.getByRole("button", { name: "Save 2 changes", exact: true })
		.click();
	expect((await refused).status()).toBe(400);
	await expect(webhookURL).toHaveAttribute("aria-invalid", "true");
	await expect(webhookURL).toBeFocused();
	await expect(
		page.getByText(
			"This doesn’t match the format the field accepts: ^https://.*$",
			{ exact: true },
		),
	).toBeVisible();
	await expect(webhookURL).toHaveValue("http://insecure.example.test");
	await expect(flows).toHaveValue("25");
	expect((await readLicense()).values).toEqual(values);
	await captureReviewCheckpoint(page, testInfo, "license-save-refused");

	await webhookURL.fill("https://example.test");
	await page.getByRole("switch", { name: "SSO", exact: true }).click();
	await chooseOption(
		page,
		page.getByRole("combobox", { name: "Tier", exact: true }),
		"pro",
	);
	await captureReviewCheckpoint(page, testInfo, "license-unsaved-changes");
	const saved = nextSave();
	await unsaved
		.getByRole("button", { name: "Save 3 changes", exact: true })
		.click();
	expect((await saved).request().postDataJSON()).toEqual({
		values: { max_flows: 25, sso: true, tier: "pro" },
	});
	await expect(unsaved).toHaveCount(0);
	await expect(
		page.getByText("3 changes saved", { exact: true }),
	).toBeVisible();
	const custom = await readLicense();
	expect(custom.values).toEqual({
		...values,
		max_flows: 25,
		sso: true,
		tier: "pro",
	});
	expect([...custom.adjusted_fields].sort()).toEqual([
		"max_flows",
		"sso",
		"tier",
	]);
	await captureReviewCheckpoint(page, testInfo, "license-saved");

	const undone = nextSave();
	await page.getByRole("button", { name: "Undo", exact: true }).click();
	expect((await undone).status()).toBe(200);
	await expect(flows).toHaveValue("10");
	await expect
		.poll(async () => (await readLicense()).adjusted_fields)
		.toEqual([]);

	const licenseRequest = (url: URL) =>
		url.pathname.endsWith(licensePath(world, organization));
	await page.route(licenseRequest, (route) =>
		route.request().method() === "GET"
			? route.abort("failed")
			: route.continue(),
	);
	const failedRefresh = page.waitForEvent(
		"requestfailed",
		(request) =>
			request.method() === "GET" && licenseRequest(new URL(request.url())),
	);
	await flows.fill("40");
	const raised = nextSave();
	await flows.press("Enter");
	expect((await raised).status()).toBe(200);
	await failedRefresh;
	await expect(flows).toHaveValue("40");
	await page.unroute(licenseRequest);
	const reset = page.getByRole("button", {
		name: `Reset Flows to ${template.name}`,
		exact: true,
	});
	await reset.click();
	await expect(flows).toHaveValue("10");
	await expect(unsaved).toContainText(`follows ${template.name}`);
	await captureReviewCheckpoint(page, testInfo, "license-reset-to-tier");
	const released = nextSave();
	await unsaved
		.getByRole("button", { name: "Save 1 change", exact: true })
		.click();
	expect((await released).request().postDataJSON()).toEqual({
		values: {},
		reset_fields: ["max_flows"],
	});
	await expect(reset).toHaveCount(0);
	const following = await readLicense();
	expect(following.values).toEqual(values);
	expect(following.adjusted_fields).toEqual([]);

	const changes = page.getByRole("region", { name: "Changes", exact: true });
	await expect(
		changes.getByRole("listitem").filter({ hasText: "Flows" }).first(),
	).toContainText(`follows ${template.name}`);
	await expect(
		changes.getByText(`Put on ${template.name}`, { exact: true }),
	).toBeVisible();

	await world.api.put(
		`${world.productPath}/licensing/templates/${template.id}`,
		{
			name: template.name,
			description: template.description,
			values: { ...values, max_flows: 60 },
		},
	);
	await expect
		.poll(async () => (await readLicense()).values.max_flows)
		.toBe(60);
	await page.reload();
	await expect(flows).toHaveValue("60");

	await adjustLicense(world, organization, { max_flows: 25 });
	await page
		.getByRole("navigation", { name: "Breadcrumb", exact: true })
		.getByRole("link", { name: "Licenses", exact: true })
		.click();
	await expect(
		page.getByRole("row").filter({ hasText: organization.name }),
	).toContainText("1 custom field");
	await page.goto(`/organizations/license/${organization.id}/values`);
	await expect(page).toHaveURL(
		new RegExp(`/organizations/license/${organization.id}/?$`),
	);
	await expect(flows).toHaveValue("25");
});

// Covers: ORGANIZATION_LICENSE_DETAIL
test("a limit's handle can be dragged and moved with the keyboard before saving", async ({
	page,
	world,
}, testInfo) => {
	await declareSchema(world);
	const organization = await createOrganization(
		world,
		await createTemplate(world, "tier", { max_flows: 100 }),
	);
	await openLicensing(page, world, `/organizations/license/${organization.id}`);
	const handle = page.getByRole("slider", {
		name: "Flows limit slider",
		exact: true,
	});
	const flows = page.getByRole("textbox", { name: "Flows limit", exact: true });
	await expect(flows).toHaveValue("100");
	await handle.focus();
	await page.keyboard.press("ArrowRight");
	await expect(flows).not.toHaveValue("100");
	await page.keyboard.press("ArrowLeft");
	await expect(flows).toHaveValue("100");
	await expect(
		page.getByRole("region", { name: "Unsaved changes", exact: true }),
	).toHaveCount(0);

	const box = await handle.boundingBox();
	if (!box) throw new Error("The limit handle is not on the page");
	const scale = Number(await handle.getAttribute("max"));
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + 8 + (box.width - 16) * (100 / scale), y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width * 0.85, y, { steps: 6 });
	await captureReviewCheckpoint(page, testInfo, "license-limit-dragged");
	await page.mouse.up();
	const dragged = Number(await flows.inputValue());
	expect(dragged).toBeGreaterThan(100);
	const saved = page.waitForResponse(
		(response) => response.request().method() === "PATCH",
	);
	await page
		.getByRole("button", { name: "Save 1 change", exact: true })
		.click();
	expect((await saved).status()).toBe(200);
	expect(
		(
			await world.api.get<OrganizationLicenseResponse>(
				licensePath(world, organization),
			)
		).values.max_flows,
	).toBe(dragged);
});

// Covers: ORGANIZATION_LICENSE_DETAIL
test("leaving with unsaved license changes asks first, and opening a usage history does not", async ({
	page,
	world,
}, testInfo) => {
	await declareSchema(world);
	const template = await createTemplate(world);
	const organization = await createOrganization(world, template);
	await openLicensing(page, world, `/organizations/license/${organization.id}`);
	const flows = page.getByRole("textbox", { name: "Flows limit", exact: true });
	const roles = page
		.getByRole("navigation", { name: "Organization sections", exact: true })
		.getByRole("link", { name: "Roles", exact: true });
	const guard = page.getByRole("alertdialog", {
		name: "Leave without saving?",
		exact: true,
	});
	await flows.fill("42");
	await page
		.getByRole("button", { name: "Usage history for Flows", exact: true })
		.click();
	await expect(
		page.getByRole("region", { name: "Flows usage history", exact: true }),
	).toBeVisible();
	await expect(guard).toHaveCount(0);
	await expect(flows).toHaveValue("42");
	await roles.click();
	await expect(guard).toContainText("1 change");
	await captureReviewCheckpoint(page, testInfo, "license-leave-guard");
	await guard.getByRole("button", { name: "Stay", exact: true }).click();
	await expect(flows).toHaveValue("42");
	await roles.click();
	await guard
		.getByRole("button", { name: "Discard and leave", exact: true })
		.click();
	await expect(roles).toHaveAttribute("aria-current", "page");
	await page
		.getByRole("navigation", { name: "Organization sections", exact: true })
		.getByRole("link", { name: "License", exact: true })
		.click();
	await expect(flows).toHaveValue("10");
	await flows.fill("42");
	await flows.fill("10");
	await expect(
		page.getByRole("region", { name: "Unsaved changes", exact: true }),
	).toHaveCount(0);
	await roles.click();
	await expect(guard).toHaveCount(0);
	await expect(roles).toHaveAttribute("aria-current", "page");
	await world.api.post(
		`${world.productPath}/licensing/templates/${template.id}/archive`,
		{},
		200,
	);
	await page.reload();
	await expect(page.getByText("Tier withdrawn", { exact: true })).toBeVisible();
});

// Covers: ORGANIZATION_LICENSE_DETAIL
test("switching product with unsaved license changes asks first, and staying keeps the product and the edit", async ({
	page,
	world,
}, testInfo) => {
	await declareSchema(world);
	const template = await createTemplate(world);
	const organization = await createOrganization(world, template);
	const other = await world.api.post<ProductResponse>("/v1/products", {
		name: world.name("other-product"),
		config: { organization_api_keys: { prefix: "other" } },
	});
	try {
		const licenseUrl = `/organizations/license/${organization.id}`;
		await openLicensing(page, world, licenseUrl);
		const flows = page.getByRole("textbox", {
			name: "Flows limit",
			exact: true,
		});
		const guard = page.getByRole("alertdialog", {
			name: "Leave without saving?",
			exact: true,
		});
		const switcher = page.getByRole("button", {
			name: /^Switch product, current:/,
		});
		const switchToOther = async () => {
			await switcher.click();
			await page
				.getByRole("menuitemradio")
				.filter({ hasText: other.name })
				.click();
		};
		await flows.fill("42");
		await switchToOther();
		await expect(guard).toContainText("1 change");
		await captureReviewCheckpoint(page, testInfo, "license-switch-guard");
		await guard.getByRole("button", { name: "Stay", exact: true }).click();
		await expect(guard).toHaveCount(0);
		await expect(page).toHaveURL(licenseUrl);
		await expect(switcher).toHaveAccessibleName(new RegExp(world.product.name));
		await expect(flows).toHaveValue("42");

		await switchToOther();
		await guard
			.getByRole("button", { name: "Discard and leave", exact: true })
			.click();
		await expect(page).toHaveURL("/organizations/license");
		await expect(switcher).toHaveAccessibleName(new RegExp(other.name));
	} finally {
		await world.api.remove(`/v1/products/${other.id}`);
	}
});

// Covers: ORGANIZATION_LICENSE_DETAIL
test("license changes can load history beyond the initial fifty records", async ({
	page,
	world,
}, testInfo) => {
	await declareSchema(world);
	const template = await createTemplate(world);
	const organization = await createOrganization(world, template);
	for (let index = 0; index < 51; index += 1)
		await adjustLicense(world, organization, { max_flows: index + 20 });
	await openLicensing(
		page,
		world,
		`/organizations/license/${organization.id}/changes`,
	);
	const changes = page.getByRole("region", { name: "Changes", exact: true });
	const firstChange = changes.getByText(`Put on ${template.name}`, {
		exact: true,
	});
	await expect(
		page.getByText("Showing 50 of 52", { exact: true }),
	).toBeVisible();
	await expect(firstChange).toHaveCount(0);
	await page
		.getByRole("button", { name: "Load older changes", exact: true })
		.scrollIntoViewIfNeeded();
	await captureReviewCheckpoint(page, testInfo, "history-first-page");
	const loadedChanges = await changes.getByRole("listitem").count();
	const historySearch = `**${licensePath(world, organization)}/history/search`;
	await page.route(historySearch, (route) =>
		route.request().postDataJSON()?.pagination?.cursor
			? route.abort("failed")
			: route.continue(),
	);
	await page
		.getByRole("button", { name: "Load older changes", exact: true })
		.click();
	await expect(
		page.getByText("Couldn’t load older changes. Try again.", { exact: true }),
	).toBeVisible();
	await expect(changes.getByRole("listitem")).toHaveCount(loadedChanges);
	await captureReviewCheckpoint(page, testInfo, "history-older-failed");
	await page.unroute(historySearch);
	await page
		.getByRole("button", { name: "Load older changes", exact: true })
		.click();
	await expect(firstChange).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Load older changes", exact: true }),
	).toHaveCount(0);
	await firstChange.scrollIntoViewIfNeeded();
	await captureReviewCheckpoint(page, testInfo, "history-all-loaded");
});

// Covers: ORGANIZATION_LICENSE, ORGANIZATION_LICENSE_DETAIL
test("organization licenses name a tier listed after the first hundred templates", async ({
	page,
	world,
}, testInfo) => {
	await declareSchema(world);
	for (let index = 0; index < 100; index += 1)
		await createTemplate(world, `aa-filler-${String(index).padStart(3, "0")}`);
	const lastTier = await createTemplate(world, "zz-last-tier");
	const matching = await createOrganization(world, lastTier, "matching");
	const customized = await createOrganization(world, lastTier, "customized");
	await adjustLicense(world, customized, { max_flows: 25 });
	await openLicensing(page, world, "/organizations/license");
	const matchingRow = page.getByRole("row").filter({ hasText: matching.name });
	await expect(matchingRow).toContainText(lastTier.name);
	await expect(matchingRow).toContainText("Matches");
	await expect(
		page.getByRole("row").filter({ hasText: customized.name }),
	).toContainText(lastTier.name);
	const search = page.getByRole("textbox", {
		name: "Search organizations",
		exact: true,
	});
	await expect
		.poll(async () => (await search.boundingBox())?.width ?? 0)
		.toBeGreaterThanOrEqual(160);
	await captureReviewCheckpoint(page, testInfo, "organizations-last-tier");
	await page.getByRole("button", { name: "Tier", exact: true }).click();
	await page
		.getByRole("dialog", { name: "Filter by tier", exact: true })
		.getByRole("checkbox", { name: lastTier.name, exact: true })
		.check();
	await page.keyboard.press("Escape");
	await expect(page.getByText("2 total", { exact: true })).toBeVisible();
	const tierFilter = page.getByRole("button", {
		name: `Tier: ${lastTier.name}`,
		exact: true,
	});
	await expect
		.poll(async () => {
			const box = await tierFilter.boundingBox();
			return box ? box.x + box.width : Number.POSITIVE_INFINITY;
		})
		.toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
	await captureReviewCheckpoint(page, testInfo, "organizations-tier-filtered");
	await page
		.getByRole("row")
		.filter({ hasText: customized.name })
		.getByRole("button", {
			name: `Actions for ${customized.name}`,
			exact: true,
		})
		.click();
	await page
		.getByRole("menuitem", { name: "View license", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: customized.name, exact: true }),
	).toBeVisible();
	await expect(page.getByText(lastTier.name, { exact: true })).toBeVisible();
	await expect(
		page.getByRole("textbox", { name: "Flows limit", exact: true }),
	).toHaveValue("25");
	await expect(
		page.getByRole("button", {
			name: `Reset Flows to ${lastTier.name}`,
			exact: true,
		}),
	).toBeVisible();
	await captureReviewCheckpoint(page, testInfo, "license-last-tier");
	await expect(
		page.getByText(`Put on ${lastTier.name}`, { exact: true }),
	).toBeVisible();
});

// Covers: ORGANIZATION_LICENSE_DETAIL
test("a license without limits shows its values and no usage", async ({
	page,
	world,
}) => {
	await declareSchema(world, [
		{ name: "seats", type: LicenseFieldType.NUMBER },
	]);
	const template = await world.api.post<LicenseTemplateResponse>(
		`${world.productPath}/licensing/templates`,
		{ name: world.name("metadata-tier"), values: { seats: 5 } },
	);
	const organization = await createOrganization(world, template);
	await openLicensing(page, world, `/organizations/license/${organization.id}`);
	await expect(
		page
			.getByRole("region", { name: "License values", exact: true })
			.getByRole("textbox", { name: "Seats", exact: true }),
	).toHaveValue("5");
	await expect(
		page.getByRole("region", { name: "Limits", exact: true }),
	).toHaveCount(0);
});
