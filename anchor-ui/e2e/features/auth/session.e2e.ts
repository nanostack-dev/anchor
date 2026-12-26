import { randomUUID } from "node:crypto";
import type { Route } from "playwright/test";
import type {
	AuthTokenResponse,
	PlatformInvitationResponse,
} from "../../../src/client";
import { createAPI } from "../../support/api";
import { expect, test, unique } from "../../support/fixtures";
import { runtime } from "../../support/runtime";
import { login, revealAccountButton } from "../../support/ui";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "parallel" });

// Covers: LOGIN
test(
	"guest protection preserves the requested route and search",
	{ tag: "@auth" },
	async ({ page }) => {
		await page.goto("/products?e2e=guard");
		await expect(page).toHaveURL(
			/\/login\?redirect=%2Fproducts%3Fe2e%3Dguard$/,
		);
		await expect(
			page.getByRole("heading", { name: "Log in to your account" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Log in", exact: true }),
		).toBeDisabled();
		await page.getByLabel("Email", { exact: true }).fill("invalid-email");
		await page.getByLabel("Password", { exact: true }).fill("short");
		await expect(
			page.getByText("Invalid email address", { exact: true }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Log in", exact: true }),
		).toBeDisabled();
	},
);

// Covers: LOGIN
test(
	"a link does not choose the server that the app calls",
	{ tag: "@auth" },
	async ({ page }) => {
		const other = "https://other-server.invalid";
		const calls: string[] = [];
		page.on("request", (request) => calls.push(request.url()));
		const inRedirect = encodeURIComponent(`/?baseUrl=${other}`);
		for (const search of [`baseUrl=${other}`, `redirect=${inRedirect}`]) {
			calls.length = 0;
			const health = page.waitForRequest(
				(request) => new URL(request.url()).pathname === "/health",
			);
			await page.goto(`/login?${search}`);
			await health;
			await expect(
				page.getByRole("heading", { name: "Log in to your account" }),
			).toBeVisible();
			expect(calls.filter((url) => url.startsWith(other))).toEqual([]);
		}
	},
);

test(
	"invalid credentials produce a real authentication failure",
	{ tag: "@auth" },
	async ({ page }) => {
		await page.goto("/login");
		await page
			.getByLabel("Email", { exact: true })
			.fill(`${unique("missing")}@example.test`);
		await page
			.getByLabel("Password", { exact: true })
			.fill("LocalA1!wrong-password");
		const failure = page.waitForResponse(
			(r) =>
				new URL(r.url()).pathname === "/v1/auth/login" &&
				r.request().method() === "POST",
		);
		await page.getByRole("button", { name: "Log in", exact: true }).click();
		expect((await failure).status()).toBe(401);
		await expect(
			page.getByRole("region", { name: "Notifications" }),
		).toContainText(/credential|password|user|login/i);
		await expect(page).toHaveURL(/\/login$/);
	},
);

test(
	"login follows an internal redirect, reloads, refreshes cookies and logs out in every tab",
	{ tag: "@auth" },
	async ({ page, session }) => {
		const api = await createAPI(runtime().apiURL);
		const account = {
			email: `${unique("session")}@example.test`,
			password: `LocalA1!${randomUUID()}`,
		};
		const invitation = await session.ownerAPI.post<PlatformInvitationResponse>(
			"/v1/platform-invitations",
			{ email: account.email },
		);
		const auth = await api.post<AuthTokenResponse>(
			"/v1/auth/register",
			{ ...account, invitation_code: invitation.code },
			200,
		);
		const userAPI = await createAPI(runtime().apiURL, auth.accessToken);
		const currentUser = await userAPI.get<{ id: string }>("/v1/me");
		try {
			await page.goto("/products");
			await expect(page).toHaveURL(/\/login\?redirect=%2Fproducts$/);
			await page.getByLabel("Email", { exact: true }).fill(account.email);
			await page.getByLabel("Password", { exact: true }).fill(account.password);
			await page.getByRole("button", { name: "Log in", exact: true }).click();
			await expect(page).toHaveURL(/\/products$/);
			await page.reload();
			await expect(
				page.getByRole("heading", { name: "Products", exact: true }),
			).toBeVisible();
			await page.evaluate(() => localStorage.removeItem("anchor_auth_state"));
			const refresh = page.waitForResponse(
				(r) => new URL(r.url()).pathname === "/v1/auth/refresh",
			);
			await page.reload();
			expect((await refresh).status()).toBe(200);
			await expect(
				page.getByRole("heading", { name: "Products", exact: true }),
			).toBeVisible();
			const otherTab = await page.context().newPage();
			await otherTab.goto("/products");
			await expect(
				otherTab.getByRole("heading", { name: "Products", exact: true }),
			).toBeVisible();
			await (await revealAccountButton(page, account.email)).click();
			const logout = page.waitForResponse(
				(r) => new URL(r.url()).pathname === "/v1/auth/logout",
			);
			await page
				.getByRole("menuitem", { name: "Log out", exact: true })
				.click();
			expect((await logout).status()).toBe(204);
			await expect(page).toHaveURL(/\/login$/);
			await expect(otherTab).toHaveURL(/\/login$/);
			await otherTab.close();
			await page.goto("/products");
			await expect(page).toHaveURL(/\/login\?redirect=%2Fproducts$/);
		} finally {
			await session.ownerAPI.remove(`/v1/platform-users/${currentUser.id}`);
			await userAPI.context.dispose();
			await api.context.dispose();
		}
	},
);

for (const [name, address] of [
	["another site", "https://example.invalid/page"],
	["a backslash", "/\\example.invalid"],
	["a tab", "/\t/example"],
]) {
	test(
		`login opens the home page when the link names ${name}`,
		{ tag: "@auth" },
		async ({ page, session }) => {
			await page.goto(`/login?redirect=${encodeURIComponent(address)}`);
			await page
				.getByLabel("Email", { exact: true })
				.fill(session.account.email);
			await page
				.getByLabel("Password", { exact: true })
				.fill(session.account.password);
			await page.getByRole("button", { name: "Log in", exact: true }).click();
			await expect(page).toHaveURL("http://127.0.0.1:3015/");
			await expect(
				page.getByRole("heading", { name: "Dashboard", exact: true }),
			).toBeVisible();
		},
	);
}

// Covers: LOGIN, REGISTER, INIT, INDEX
test(
	"a signed-in person who opens a page for guests lands on the Dashboard",
	{ tag: "@auth" },
	async ({ page, session }) => {
		await login(page, session.account);
		const dashboard = page.getByRole("heading", {
			name: "Dashboard",
			exact: true,
		});
		const guestHeadings = page.getByRole("heading", {
			name: /^(Log in to your account|Create an account|Welcome to Anchor)$/,
		});
		for (const address of ["/login", "/register", "/init", "/LOGIN/"]) {
			let answerHealth = () => {};
			const held = new Promise<void>((resolve) => {
				answerHealth = resolve;
			});
			await page.route("**/health", async (route) => {
				await held;
				await route.continue();
			});
			await page.goto(address);
			await expect(page.getByText("Checking platform setup…")).toBeVisible();
			await expect(guestHeadings).toHaveCount(0);
			answerHealth();
			await expect(dashboard).toBeVisible();
			await expect(page).toHaveURL("http://127.0.0.1:3015/");
			await expect(guestHeadings).toHaveCount(0);
			await page.unroute("**/health");
		}

		await page.goto("/login?redirect=%2Fproducts%3Fe2e%3Dkept");
		await expect(page).toHaveURL(/\/products\?e2e=kept$/);
		await page.goto(
			`/login?redirect=${encodeURIComponent("https://example.invalid/page")}`,
		);
		await expect(dashboard).toBeVisible();
		await expect(page).toHaveURL("http://127.0.0.1:3015/");
	},
);

// Covers: PRODUCTS
test(
	"a failed platform check offers a retry and keeps the address",
	{ tag: "@auth" },
	async ({ page, session }) => {
		await login(page, session.account);
		for (const offline of [false, true]) {
			await page.route("**/health", async (route) => {
				await page.context().setOffline(offline);
				await route.fulfill({ status: 503 });
			});
			await page.goto("/products?e2e=kept");
			const retry = page.getByRole("button", {
				name: "Try Again",
				exact: true,
			});
			await expect(retry).toBeVisible({ timeout: 12_000 });
			await expect(page).toHaveURL(/\/products\?e2e=kept$/);
			await page.unroute("**/health");
			// Back online, the app asks again by itself.
			if (offline) await page.context().setOffline(false);
			else await retry.click();
			await expect(
				page.getByRole("heading", { name: "Products", exact: true }),
			).toBeVisible();
			await expect(page).toHaveURL(/\/products\?e2e=kept$/);
		}
	},
);

// Covers: LOGIN
test(
	"a session that the server ended leads to the log-in page and back",
	{ tag: "@auth" },
	async ({ page, session }) => {
		await login(page, session.account);
		const refuse = (route: Route) =>
			route.fulfill({ status: 401, json: { errors: [] } });
		await page.route("**/v1/me", refuse);
		await page.route("**/v1/auth/refresh", refuse);
		await page.goto("/products?e2e=ended");
		await expect(page).toHaveURL(
			/\/login\?redirect=%2Fproducts%3Fe2e%3Dended$/,
		);
		await page.goto("/login");
		await expect(
			page.getByRole("heading", { name: "Log in to your account" }),
		).toBeVisible();
		await expect(page).toHaveURL(/\/login$/);
	},
);

// Covers: LOGIN, INDEX
test(
	"an unknown address leads to the log-in page, then says that the page was not found",
	{ tag: "@auth" },
	async ({ page, session }) => {
		await page.goto("/nothing");
		await expect(page).toHaveURL(/\/login\?redirect=%2Fnothing$/);
		await page.getByLabel("Email", { exact: true }).fill(session.account.email);
		await page
			.getByLabel("Password", { exact: true })
			.fill(session.account.password);
		await page.getByRole("button", { name: "Log in", exact: true }).click();
		await expect(page).toHaveURL(/\/nothing$/);
		await expect(
			page.getByRole("heading", { name: "Page not found", exact: true }),
		).toBeVisible();
		await page.getByRole("link", { name: "Go to the Dashboard" }).click();
		await expect(
			page.getByRole("heading", { name: "Dashboard", exact: true }),
		).toBeVisible();
	},
);
