import { ROUTE_PATHS } from "@/routes/routePaths";
import type { AnyRouter } from "@tanstack/react-router";

const isSearchParamValue = (
	value: unknown,
): value is string | number | boolean => {
	return (
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean"
	);
};

const toURLSearchParams = (search: Record<string, unknown> | undefined) => {
	const params = new URLSearchParams();

	for (const [key, value] of Object.entries(search ?? {})) {
		if (isSearchParamValue(value)) {
			params.append(key, String(value));
			continue;
		}

		if (!Array.isArray(value)) {
			continue;
		}

		for (const item of value) {
			if (isSearchParamValue(item)) {
				params.append(key, String(item));
			}
		}
	}

	return params;
};

const REWRITTEN_BY_BROWSER = /[\p{Cc}\\]/u;

/**
 * Returns an address as the browser would open it when it is a path of this
 * app, and null for anything else. A path that starts with two slashes names
 * another host when it is read again without the origin.
 */
const toAppPath = (address: string): string | null => {
	if (!address.startsWith("/") || REWRITTEN_BY_BROWSER.test(address)) {
		return null;
	}

	try {
		const { origin } = window.location;
		const url = new URL(address, origin);
		const path = url.pathname + url.search + url.hash;
		return url.origin === origin && !path.startsWith("//") ? path : null;
	} catch {
		return null;
	}
};

/**
 * NavigationController handles redirect management and post-authentication navigation
 * This class provides centralized navigation logic for the authentication flow
 */
export class NavigationController {
	private router: AnyRouter | null = null;
	private readonly REDIRECT_PARAM = "redirect";
	private readonly DEFAULT_HOME_ROUTE = ROUTE_PATHS.INDEX;
	private readonly SAFE_ROUTES: string[] = [
		ROUTE_PATHS.INIT,
		ROUTE_PATHS.LOGIN,
		ROUTE_PATHS.REGISTER,
		ROUTE_PATHS.INDEX,
	];

	/**
	 * Initialize the NavigationController with a router instance
	 */
	setRouter(router: AnyRouter): void {
		this.router = router;
	}

	/**
	 * Redirects to a specific route with optional URL preservation
	 * @param targetRoute - The route to redirect to
	 * @param preserveCurrentUrl - Whether to preserve the current URL as a redirect parameter
	 */
	redirectToRoute(targetRoute: string, preserveCurrentUrl = false): void {
		if (!this.router) {
			console.error("NavigationController: Router not initialized");
			window.location.href = targetRoute;
			return;
		}

		try {
			const currentLocation = this.router.state.location;

			if (
				preserveCurrentUrl &&
				this.shouldPreserveUrl(currentLocation.pathname, targetRoute)
			) {
				const searchParams = toURLSearchParams(currentLocation.search);
				const fullCurrentUrl =
					currentLocation.pathname +
					(searchParams.toString() ? `?${searchParams.toString()}` : "");

				this.router.navigate({
					to: targetRoute,
					search: {
						[this.REDIRECT_PARAM]: fullCurrentUrl,
					},
				});
			} else {
				this.router.navigate({
					to: targetRoute,
				});
			}
		} catch (error) {
			console.error("NavigationController: Error during redirect", error);
			window.location.href = targetRoute;
		}
	}

	/**
	 * Handles navigation after successful authentication
	 * @param redirectUrl - Optional redirect URL from search parameters
	 */
	handleSuccessfulAuth(redirectUrl?: string): void {
		const fallbackTarget = this.determinePostAuthRoute(redirectUrl);

		if (!this.router) {
			console.error("NavigationController: Router not initialized");
			window.location.href = fallbackTarget;
			return;
		}

		try {
			const targetUrl = fallbackTarget;

			console.log(
				"NavigationController: Handling successful auth, redirecting to:",
				targetUrl,
			);

			this.router.navigate({
				to: targetUrl,
				replace: true,
			});
		} catch (error) {
			console.error(
				"NavigationController: Error during post-auth navigation",
				error,
			);
			window.location.href = this.DEFAULT_HOME_ROUTE;
		}
	}

	/**
	 * Extracts the redirect URL from the current location's search parameters
	 */
	getRedirectUrl(): string | null {
		if (!this.router) {
			return null;
		}

		const search = this.router.state.location.search;
		const redirectValue = search?.[this.REDIRECT_PARAM];
		return typeof redirectValue === "string" ? redirectValue : null;
	}

	/**
	 * Validates that a redirect URL is safe to use
	 * @param url - The URL to validate
	 */
	isValidRedirectUrl(url: string): boolean {
		return this.toSafePath(url) !== null;
	}

	/**
	 * Gets a safe redirect URL, falling back to home if invalid
	 * @param redirectUrl - The redirect URL to validate
	 * @param fallback - Fallback URL if redirect is invalid
	 */
	getSafeRedirectUrl(
		redirectUrl?: string,
		fallback: string = this.DEFAULT_HOME_ROUTE,
	): string {
		return this.toSafePath(redirectUrl) ?? fallback;
	}

	private toSafePath(url: unknown): string | null {
		if (typeof url !== "string") {
			return null;
		}

		const path = toAppPath(url);
		return path !== null && this.isInternalRoute(path) ? path : null;
	}

	/**
	 * Determines if the current URL should be preserved when redirecting
	 * @param currentPath - Current path
	 * @param targetRoute - Target route for redirect
	 */
	private shouldPreserveUrl(currentPath: string, targetRoute: string): boolean {
		if (this.isAuthPage(currentPath)) {
			return false;
		}

		if (targetRoute !== "/login") {
			return false;
		}

		if (this.SAFE_ROUTES.includes(currentPath)) {
			return false;
		}

		return true;
	}

	/**
	 * Determines the appropriate route after successful authentication
	 * @param redirectUrl - Optional redirect URL
	 */
	private determinePostAuthRoute(redirectUrl?: string): string {
		if (!redirectUrl) {
			return this.DEFAULT_HOME_ROUTE;
		}

		const redirectPath = this.toSafePath(redirectUrl);
		if (redirectPath === null) {
			console.warn(
				"NavigationController: Invalid redirect URL, using fallback:",
				redirectUrl,
			);
			return this.DEFAULT_HOME_ROUTE;
		}

		const { pathname } = new URL(redirectPath, window.location.origin);
		return this.isAuthPage(pathname) ? this.DEFAULT_HOME_ROUTE : redirectPath;
	}

	/**
	 * Checks if a path is an authentication-related page
	 * @param path - The path to check
	 */
	private isAuthPage(path: string): boolean {
		return path === "/login" || path === "/register" || path === "/init";
	}

	/**
	 * Checks if a route is considered internal/safe
	 * @param path - The path to check
	 */
	private isInternalRoute(path: string): boolean {
		const suspiciousPatterns = [
			"javascript:",
			"data:",
			"vbscript:",
			"file:",
			"ftp:",
			"<script",
			"javascript%3a",
			"data%3a",
		];

		const lowerPath = path.toLowerCase();
		return !suspiciousPatterns.some((pattern) => lowerPath.includes(pattern));
	}
}

export const navigationController = new NavigationController();
