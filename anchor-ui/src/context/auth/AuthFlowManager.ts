import { ROUTE_PATHS } from "@/routes/routePaths";
import { AuthFlowState } from "./AuthContext";

export class AuthFlowManager {
	determineAuthState(
		tenantInitialized: boolean,
		isAuthenticated: boolean,
		authLoading: boolean,
		tenantLoading: boolean,
		authError?: { type: string; retryable: boolean } | null,
	): AuthFlowState {
		// Loading must win before we inspect tenant initialization or auth errors,
		// otherwise bootstrapping can redirect to /init or /login using placeholder data.
		if (authLoading || tenantLoading) {
			return AuthFlowState.LOADING;
		}

		// If tenantservice is not initialized, user needs to complete initialization
		if (!tenantInitialized) {
			return AuthFlowState.TENANT_NOT_INITIALIZED;
		}
		//If error is type auth and retryable is false, then return UNAUTHENTICATED state
		if (authError && authError.type === "auth" && !authError.retryable) {
			return AuthFlowState.UNAUTHENTICATED;
		}
		if (authError) {
			return AuthFlowState.ERROR;
		}

		return isAuthenticated
			? AuthFlowState.AUTHENTICATED
			: AuthFlowState.UNAUTHENTICATED;
	}

	/**
	 * Determines what route the user should be on based on their current path and auth state.
	 * Returns null if the current path is appropriate for the auth state.
	 */
	getRequiredRoute(
		currentPath: string,
		authState: AuthFlowState,
	): string | null {
		switch (authState) {
			case AuthFlowState.LOADING:
				// During loading, don't redirect - let the current page handle loading state
				return null;

			case AuthFlowState.ERROR:
				// During error state, don't redirect - let the current page handle error state
				return null;

			case AuthFlowState.TENANT_NOT_INITIALIZED:
				// User should be on /init page
				if (currentPath !== ROUTE_PATHS.INIT) {
					return ROUTE_PATHS.INIT;
				}
				return null;

			case AuthFlowState.UNAUTHENTICATED:
				// User should be on login or register pages
				if (
					currentPath !== ROUTE_PATHS.LOGIN &&
					currentPath !== ROUTE_PATHS.REGISTER
				) {
					return ROUTE_PATHS.LOGIN;
				}
				return null;

			case AuthFlowState.AUTHENTICATED:
				// Authenticated users should not be on auth pages
				if (
					currentPath === ROUTE_PATHS.LOGIN ||
					currentPath === ROUTE_PATHS.REGISTER ||
					currentPath === ROUTE_PATHS.INIT
				) {
					return ROUTE_PATHS.INDEX;
				}
				return null;

			default:
				return null;
		}
	}
}

export const authFlowManager = new AuthFlowManager();
