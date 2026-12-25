import { randomUUID } from "node:crypto";
import type {
	AuthTokenResponse,
	PlatformInvitationResponse,
} from "../../../src/client";
import { createAPI } from "../../support/api";
import { expect, test, unique } from "../../support/fixtures";
import { runtime } from "../../support/runtime";
import { revealAccountButton } from "../../support/ui";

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
