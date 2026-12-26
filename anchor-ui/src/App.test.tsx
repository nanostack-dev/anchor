import { client } from "@/client/client.gen";
import { AppDesignSystemProvider } from "@/components/layout/theme/AppDesignSystemProvider";
import { ThemeSettingProvider } from "@/components/layout/theme/ThemeSetting";
import { createQueryClient } from "@/lib/query-client";
import { router } from "@/routeTree";
import {
	QueryClientProvider,
	focusManager,
	onlineManager,
} from "@tanstack/react-query";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const AUTH_STATE_KEY = "anchor_auth_state";
const GUEST_HEADINGS = [
	"Log in to your account",
	"Create an account",
	"Welcome to Anchor",
];

let root: Root | undefined;
let headingsSeen: Set<string>;
let observer: MutationObserver;

function storeSession() {
	const claims = {
		user_id: "user_ada",
		tenant_id: "tnt_test",
		exp: Math.floor(Date.now() / 1000) + 3600,
	};
	localStorage.setItem(
		AUTH_STATE_KEY,
		JSON.stringify({
			user: claims,
			token: `e30.${btoa(JSON.stringify(claims))}.`,
			timestamp: Date.now(),
		}),
	);
}

/** Node brings a storage of its own from version 25, which hides the one of jsdom. */
function memoryStorage() {
	const entries = new Map<string, string>();
	return {
		getItem: (key: string) => entries.get(key) ?? null,
		setItem: (key: string, value: string) => void entries.set(key, value),
		removeItem: (key: string) => void entries.delete(key),
	};
}

const headings = () =>
	Array.from(document.querySelectorAll("h1"), (each) => each.textContent ?? "");

async function openApp(
	address: string,
	server: {
		health: () => Promise<Response>;
		me?: () => Response;
		refresh?: () => Response;
	},
) {
	window.history.replaceState(null, "", address);
	const calls: string[] = [];
	vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		const { pathname } = new URL(url, window.origin);
		calls.push(pathname);
		if (pathname === "/health") {
			const signal = init?.signal;
			return Promise.race([
				server.health(),
				new Promise<never>((_, reject) => {
					signal?.addEventListener("abort", () => reject(signal.reason));
				}),
			]);
		}
		if (pathname === "/v1/me")
			return Promise.resolve(
				server.me?.() ??
					Response.json({ id: "user_ada", email: "ada@example.com" }),
			);
		if (pathname === "/v1/auth/refresh")
			return Promise.resolve(
				server.refresh?.() ?? new Response(null, { status: 401 }),
			);
		return Promise.resolve(Response.json({ items: [], total: 0, count: 0 }));
	});

	client.setConfig({ baseUrl: window.origin });
	// The app has one router for its whole life: forget the page of the last test.
	router.stores.setMatches([]);
	const container = document.createElement("div");
	document.body.append(container);
	const created = createRoot(container);
	root = created;
	await act(async () => {
		created.render(
			<ThemeSettingProvider persist={false} defaultTheme="light">
				<AppDesignSystemProvider>
					<QueryClientProvider client={createQueryClient()}>
						<App />
					</QueryClientProvider>
				</AppDesignSystemProvider>
			</ThemeSettingProvider>,
		);
	});
	return calls;
}

const button = (name: string) =>
	Array.from(document.querySelectorAll("button")).find(
		(each) => each.textContent === name,
	);

const linkTo = (href: string) =>
	Array.from(document.querySelectorAll("main a")).find(
		(each) => each.getAttribute("href") === href,
	);

const shows = (text: string, timeout = 5_000) =>
	vi.waitFor(
		async () => {
			await act(async () => {});
			expect(document.body.textContent).toContain(text);
		},
		{ timeout, interval: 20 },
	);

const ready = (tenantInitialized = true) =>
	Promise.resolve(Response.json({ tenant_initialized: tenantInitialized }));

const guestPagesSeen = () =>
	GUEST_HEADINGS.filter((heading) => headingsSeen.has(heading));

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("localStorage", memoryStorage());
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("scrollTo", () => {});
	for (const method of ["log", "warn", "error"] as const)
		vi.spyOn(console, method).mockImplementation(() => {});
	headingsSeen = new Set();
	observer = new MutationObserver(() => {
		for (const heading of headings()) headingsSeen.add(heading);
	});
	observer.observe(document.body, { childList: true, subtree: true });
});

afterEach(async () => {
	observer.disconnect();
	await act(async () => root?.unmount());
	root = undefined;
	document.body.replaceChildren();
	focusManager.setFocused(undefined);
	onlineManager.setOnline(true);
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe(
	"the page that opens for the state of the session",
	{
		timeout: 20_000,
	},
	() => {
		it.each(["/login", "/register", "/init", "/login/", "/LOGIN", "/init/"])(
			"opens the Dashboard for a signed-in person at %s",
			async (address) => {
				storeSession();
				let answer = (_: Response) => {};
				await openApp(address, {
					health: () =>
						new Promise((resolve) => {
							answer = resolve;
						}),
				});
				await shows("Checking platform setup…");
				answer(Response.json({ tenant_initialized: true }));
				await shows("Welcome back, ada@example.com");
				expect(window.location.pathname).toBe("/");
				expect(guestPagesSeen()).toEqual([]);
			},
		);

		it.each([
			["/settings/app", "/settings/app"],
			["/settings/app?from=mail", "/settings/app?from=mail"],
			["https://other.example/page", "/"],
			["//other.example", "/"],
			["/login?redirect=/login", "/"],
		])("opens the return address %s at %s", async (redirect, path) => {
			storeSession();
			await openApp(`/login?redirect=${encodeURIComponent(redirect)}`, {
				health: () => ready(),
			});
			await vi.waitFor(async () => {
				await act(async () => {});
				expect(window.location.pathname + window.location.search).toBe(path);
			});
			expect(guestPagesSeen()).toEqual([]);
		});

		it.each([
			["/login/?redirect=%2Fproducts", "Log in to your account"],
			["/Register/?invitationCode=code_1", "Create an account"],
		])("opens the page for guests at %s", async (address, heading) => {
			await openApp(address, { health: () => ready() });
			await shows(heading);
			expect(guestPagesSeen()).toEqual([heading]);
			expect(address.endsWith(window.location.search)).toBe(true);
		});

		it("opens the log-in page for a guest and keeps the address", async () => {
			await openApp("/settings/app", { health: () => ready() });
			await shows("Log in to your account");
			expect(window.location.search).toBe("?redirect=%2Fsettings%2Fapp");
		});

		it("asks a guest at an unknown address to log in", async () => {
			await openApp("/nothing/here", { health: () => ready() });
			await shows("Log in to your account");
			expect(window.location.search).toBe("?redirect=%2Fnothing%2Fhere");
		});

		it("tells a signed-in person that the page was not found", async () => {
			storeSession();
			await openApp("/nothing/here", { health: () => ready() });
			await shows("Page not found");
			expect(linkTo("/")?.textContent).toBe("Go to the Dashboard");
			expect(window.location.pathname).toBe("/nothing/here");
		});

		it("does not call a failed account request a missing page", async () => {
			vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
			storeSession();
			let down = true;
			await openApp("/nothing/here", {
				health: () => ready(),
				me: () =>
					down
						? new Response(null, { status: 503 })
						: Response.json({ id: "user_ada", email: "ada@example.com" }),
			});
			await shows("Unable to load your account");
			expect(document.body.textContent).not.toContain("Page not found");
			expect(button("Log in again")).toBeDefined();
			down = false;
			await act(async () => button("Try again")?.click());
			await shows("Page not found");
		});

		it("opens the setup page when setup is not finished", async () => {
			storeSession();
			await openApp("/login", { health: () => ready(false) });
			await shows("Welcome to Anchor");
			expect(window.location.pathname).toBe("/init");
			expect(guestPagesSeen()).toEqual(["Welcome to Anchor"]);
		});

		it("keeps the address when the platform check fails, then goes on", async () => {
			vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
			storeSession();
			let down = true;
			await openApp("/settings/app", {
				health: () =>
					down ? Promise.resolve(new Response(null, { status: 503 })) : ready(),
			});
			await shows("Service unavailable");
			expect(window.location.pathname).toBe("/settings/app");
			down = false;
			await act(async () => button("Try Again")?.click());
			await shows("App settings");
			expect(window.location.pathname).toBe("/settings/app");
			expect(guestPagesSeen()).toEqual([]);
		});

		it("waits for a platform check that pauses in a hidden tab", async () => {
			vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
			focusManager.setFocused(false);
			storeSession();
			let down = true;
			await openApp("/settings/app", {
				health: () =>
					down ? Promise.resolve(new Response(null, { status: 503 })) : ready(),
			});
			await act(() => vi.advanceTimersByTimeAsync(20_000));
			await shows("Checking platform setup…");
			down = false;
			await act(async () => focusManager.setFocused(true));
			await shows("App settings");
			expect(window.location.pathname).toBe("/settings/app");
			expect(guestPagesSeen()).toEqual([]);
		});

		it("keeps the address when the browser is offline, then goes on", async () => {
			vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
			onlineManager.setOnline(false);
			storeSession();
			let down = true;
			await openApp("/settings/app", {
				health: () =>
					down ? Promise.reject(new TypeError("Failed to fetch")) : ready(),
			});
			await shows("Service unavailable");
			down = false;
			onlineManager.setOnline(true);
			await act(async () => button("Try Again")?.click());
			await shows("App settings");
			expect(window.location.pathname).toBe("/settings/app");
			expect(guestPagesSeen()).toEqual([]);
		});

		it("keeps the page when a later platform check fails", async () => {
			vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
			storeSession();
			let down = false;
			const calls = await openApp("/settings/app", {
				health: () =>
					down ? Promise.resolve(new Response(null, { status: 503 })) : ready(),
			});
			await shows("App settings");
			down = true;
			window.dispatchEvent(new Event("visibilitychange"));
			await act(() => vi.advanceTimersByTimeAsync(20_000));
			expect(calls.filter((path) => path === "/health")).toHaveLength(5);
			await shows("App settings");
			expect(document.body.textContent).not.toContain("Service unavailable");
		});

		it("stops waiting for a platform check that never answers", async () => {
			vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
			vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
				const controller = new AbortController();
				setTimeout(
					() => controller.abort(new DOMException("Timed out", "TimeoutError")),
					ms,
				);
				return controller.signal;
			});
			storeSession();
			await openApp("/login", { health: () => new Promise(() => {}) });
			await act(() => vi.advanceTimersByTimeAsync(15_000));
			await shows("Service unavailable");
			expect(guestPagesSeen()).toEqual([]);
		});

		it("opens the log-in page when the server ended the stored session", async () => {
			storeSession();
			const calls = await openApp("/login?redirect=%2Fsettings%2Fapp", {
				health: () => ready(),
				me: () => new Response(null, { status: 401 }),
			});
			await shows("Log in to your account");
			expect(window.location.search).toBe("?redirect=%2Fsettings%2Fapp");
			expect(localStorage.getItem(AUTH_STATE_KEY)).toBeNull();
			expect(calls.filter((path) => path === "/v1/auth/refresh")).toHaveLength(
				1,
			);
		});
	},
);
