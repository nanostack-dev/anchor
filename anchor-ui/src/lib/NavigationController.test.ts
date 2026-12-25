import {
	createBrowserHistory,
	createRootRoute,
	createRoute,
	createRouter,
} from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavigationController } from "./NavigationController";

const appPaths = [
	"/",
	"/products",
	"/products?view=table&q=a%20b#row-2",
	"/products?next=https%3A%2F%2Fother.example%2Fx",
	"/products/caf%C3%A9",
	"/products/a%2Fb",
	"/products/a:b@c",
];

const rewrittenPaths: [name: string, value: string, path: string][] = [
	["unicode", "/products/café?q=é#ü", "/products/caf%C3%A9?q=%C3%A9#%C3%BC"],
	["dot segments", "/a/../products?c=1", "/products?c=1"],
];

const otherAddresses: [name: string, value: string][] = [
	["an empty string", ""],
	["a relative path", "products"],
	["a tab", "/\t/other.example"],
	["a tab before the path", "\t//other.example"],
	["a tab in a short name", "/\t/other"],
	["a newline", "/\n/other.example"],
	["a carriage return", "/\r/other.example"],
	["a null character", "/\0/other.example"],
	["a delete character", "/a\x7fb"],
	["a control character later in the path", "/a?b=1\n2"],
	["a backslash host", "/\\other.example"],
	["two backslashes", "/\\\\other.example"],
	["a backslash and a slash", "/\\/other.example"],
	["a backslash anywhere in the path", "/a\\b"],
	["a protocol-relative URL", "//other.example"],
	["three slashes", "///other.example"],
	["a parent segment before two slashes", "/..//other.example"],
	["a dot segment before two slashes", "/.//other.example"],
	["a folder and its parent before two slashes", "/a/..//other.example"],
	["an encoded parent segment", "/%2e%2e//other.example"],
	["a host that no browser can read", "//["],
	["encoded slashes", "%2F%2Fother.example"],
	["an absolute URL", "https://other.example"],
	["a scheme without slashes", "https:other.example"],
	["a user before the host", "http://localhost:3000@other.example/"],
	["another port", "http://localhost:8443/"],
	["another scheme", "ftp://localhost:3000/"],
	["a javascript URL", "javascript:alert(1)"],
	["a data URL", "data:text/html,hello"],
	["a blob URL", "blob:http://localhost:3000/1"],
];

const signInWith = async (redirect: string | undefined) => {
	window.history.replaceState(null, "", "/login");
	const rootRoute = createRootRoute();
	const router = createRouter({
		history: createBrowserHistory(),
		routeTree: rootRoute.addChildren([
			createRoute({ getParentRoute: () => rootRoute, path: "/" }),
			createRoute({ getParentRoute: () => rootRoute, path: "$" }),
		]),
	});
	await router.load();
	const controller = new NavigationController();
	controller.setRouter(router);
	controller.handleSuccessfulAuth(redirect);
	await vi.waitFor(() => {
		router.history.flush();
		expect(window.location.pathname).not.toBe("/login");
	});
	router.history.destroy();
	return window.location.href;
};

describe("the address to open after sign-in", () => {
	const controller = new NavigationController();

	beforeEach(() => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each(appPaths)("keeps %s", (path) => {
		expect(controller.isValidRedirectUrl(path)).toBe(true);
		expect(controller.getSafeRedirectUrl(path)).toBe(path);
	});

	it.each(rewrittenPaths)(
		"returns %s as the browser would open it",
		(_name, value, path) => {
			expect(controller.getSafeRedirectUrl(value)).toBe(path);
		},
	);

	it.each(otherAddresses)("replaces %s with the fallback", (_name, value) => {
		expect(controller.isValidRedirectUrl(value)).toBe(false);
		expect(controller.getSafeRedirectUrl(value)).toBe("/");
	});

	it.each(appPaths)("opens %s", async (path) => {
		expect(await signInWith(path)).toBe(new URL(path, window.origin).href);
	});

	it.each([
		["/%09/other.example"],
		["/%5Cother.example"],
		["/%2Fother.example"],
		["/%2F%2Fother.example"],
	])("stays on this app for the encoded path %s", async (path) => {
		expect(new URL(await signInWith(path)).origin).toBe(window.origin);
	});

	it.each([...otherAddresses, ["the log-in page", "/login?redirect=/login"]])(
		"opens the home page for %s",
		async (_name, value) => {
			expect(await signInWith(value)).toBe(`${window.origin}/`);
		},
	);
});
