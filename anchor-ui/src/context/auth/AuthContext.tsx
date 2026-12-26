import { useMutation, useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { jwtDecode } from "jwt-decode";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";

import { refreshToken } from "@/client";
import { logoutMutation } from "@/client/@tanstack/react-query.gen";
import { client } from "@/client/client.gen";
import { navigationController } from "@/lib/NavigationController";
import { isHttpQueryError, unwrapQuery } from "@/lib/http-query-error";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { authFlowManager } from "./AuthFlowManager";

export interface AuthClaims {
	user_id: string;
	tenant_id: string;
	iss?: string;
	sub?: string;
	aud?: string | string[];
	exp?: number;
	nbf?: number;
	iat?: number;
	jti?: string;

	[key: string]: unknown;
}

export enum AuthFlowState {
	LOADING = "loading",
	TENANT_NOT_INITIALIZED = "tenant_not_initialized",
	UNAUTHENTICATED = "unauthenticated",
	AUTHENTICATED = "authenticated",
	ERROR = "error",
}

export interface AuthError {
	type: "network" | "auth" | "tenantservice" | "token" | "unknown";
	message: string;
	retryable: boolean;
	timestamp: number;
}

interface AuthContextType {
	user: AuthClaims | null;
	isAuthenticated: boolean;
	token: string | null;
	isTenantInitialized: boolean;

	authLoading: boolean;
	tenantLoading: boolean;

	authError: AuthError | null;
	retryAuth: () => void;

	login: (token: string, user: AuthClaims) => void;
	logout: () => void;
	/**
	 * Asks for a new token after the server refused the current one. Signs out
	 * when the session has ended, and resolves to false when there is no new token.
	 */
	renewSession: () => Promise<boolean>;

	authFlowState: AuthFlowState;

	handleSuccessfulAuth: (redirectUrl?: string) => void;
}

const AuthContext = createContext<AuthContextType>({
	user: null,
	isAuthenticated: false,
	token: null,
	isTenantInitialized: false,

	authLoading: true,
	tenantLoading: true,

	authError: null,
	retryAuth: () => {},

	login: () => {},
	logout: () => {},
	renewSession: async () => false,

	authFlowState: AuthFlowState.LOADING,

	handleSuccessfulAuth: () => {},
});

const AUTH_STATE_KEY = "anchor_auth_state";
const HEALTH_TIMEOUT_MS = 15_000;

interface AuthState {
	user: AuthClaims | null;
	token: string | null;
	timestamp: number;
}

interface HealthResponse {
	tenant_initialized: boolean;
}

interface HealthQueryError extends Error {
	status?: number;
}

/** The server refused the session itself, as opposed to failing to answer. */
function isSessionEnded(error: unknown): boolean {
	return isHttpQueryError(error) && error.status === 401;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
	children,
}) => {
	const [user, setUser] = useState<AuthClaims | null>(null);
	const [token, setToken] = useState<string | null>(null);
	const [authLoading, setAuthLoading] = useState(true);
	const [sessionError, setAuthError] = useState<AuthError | null>(null);
	const [shouldBootstrapRefresh, setShouldBootstrapRefresh] = useState(false);

	// Refs for tracking state changes and preventing infinite loops
	const isInitializing = useRef(true);

	// Stable ref always holding the current token — used by the request interceptor
	// so we never need to re-register the interceptor when the token changes.
	const tokenRef = useRef<string | null>(null);

	const saveAuthState = useCallback(
		(authUser: AuthClaims | null, authToken: string | null) => {
			try {
				const authState: AuthState = {
					user: authUser,
					token: authToken,
					timestamp: Date.now(),
				};

				localStorage.setItem(AUTH_STATE_KEY, JSON.stringify(authState));
			} catch (error) {
				console.warn("Failed to save auth state to localStorage:", error);
			}
		},
		[],
	);

	const loadAuthState = useCallback((): AuthState | null => {
		try {
			const stored = localStorage.getItem(AUTH_STATE_KEY);
			if (!stored) return null;

			const authState: AuthState = JSON.parse(stored);

			if (authState.token) {
				try {
					const claims = jwtDecode<AuthClaims>(authState.token);
					const isExpired = dayjs.unix(claims.exp || 0).isBefore(dayjs());

					// The entry stays: removing it would sign out the other tabs, and
					// the refresh cookie may still renew the session.
					if (isExpired) return null;

					// Update user claims from token if they don't match
					if (JSON.stringify(authState.user) !== JSON.stringify(claims)) {
						authState.user = claims;
					}
				} catch (tokenError) {
					console.warn("Invalid token in stored auth state:", tokenError);
					localStorage.removeItem(AUTH_STATE_KEY);
					return null;
				}
			}

			return authState;
		} catch (error) {
			console.warn("Failed to load auth state from localStorage:", error);
			localStorage.removeItem(AUTH_STATE_KEY);
			return null;
		}
	}, []);

	const clearAuthState = useCallback(() => {
		try {
			localStorage.removeItem(AUTH_STATE_KEY);
		} catch (error) {
			console.warn("Failed to clear auth state from localStorage:", error);
		}
	}, []);

	// Register the request interceptor once at mount.
	// It reads from tokenRef so it always sends the current token without
	// needing to be re-registered every time the token changes.
	useEffect(() => {
		const interceptorId = client.interceptors.request.use((request) => {
			if (tokenRef.current) {
				request.headers.set("Authorization", `Bearer ${tokenRef.current}`);
			}
			return request;
		});

		return () => {
			client.interceptors.request.eject(interceptorId);
		};
	}, []);

	useEffect(() => {
		if (!isInitializing.current) return;

		const storedState = loadAuthState();
		const restoredSession = !!(storedState?.token && storedState.user);

		if (storedState?.token && storedState.user) {
			console.log("AuthContext: Restoring auth state from localStorage");
			tokenRef.current = storedState.token;
			setToken(storedState.token);
			setUser(storedState.user);
		}

		// If there is no restored bearer token, keep auth loading active until
		// we attempt cookie-based bootstrap refresh or determine the user is anonymous.
		setAuthLoading(!restoredSession);
		setShouldBootstrapRefresh(!restoredSession);

		isInitializing.current = false;
	}, [loadAuthState]);

	// The browser reports a write to localStorage only to the other tabs.
	useEffect(() => {
		const followOtherTab = (event: StorageEvent) => {
			// A null key means the whole storage was cleared.
			if (event.key !== AUTH_STATE_KEY && event.key !== null) return;

			const signedOut = event.newValue === null;
			const stored = signedOut ? null : loadAuthState();
			if (!signedOut && !stored) return;

			const wasSignedIn = !!tokenRef.current;
			tokenRef.current = stored?.token ?? null;
			// The route guard on /login reads this state, so it must be rendered first.
			flushSync(() => {
				setToken(stored?.token ?? null);
				setUser(stored?.user ?? null);
				setAuthLoading(false);
				setShouldBootstrapRefresh(false);
				setAuthError(null);
			});
			if (signedOut && wasSignedIn) {
				navigationController.redirectToRoute(ROUTE_PATHS.LOGIN);
			}
		};

		window.addEventListener("storage", followOtherTab);
		return () => window.removeEventListener("storage", followOtherTab);
	}, [loadAuthState]);

	const refresh = useMutation({
		mutationFn: () => unwrapQuery(refreshToken({ credentials: "include" })),
		mutationKey: ["refreshToken"],
		onSuccess: (data) => {
			const claims = jwtDecode<AuthClaims>(data.accessToken);
			tokenRef.current = data.accessToken;
			setToken(data.accessToken);
			setUser(claims);
			setAuthLoading(false);
			setShouldBootstrapRefresh(false);
			setAuthError(null);
			saveAuthState(claims, data.accessToken);

			return data;
		},
		onError: (error) => {
			console.error("Failed to refresh token", error);
			const hasActiveToken = !!tokenRef.current;

			if (!hasActiveToken) {
				tokenRef.current = null;
				setToken(null);
				setUser(null);
				if (isSessionEnded(error)) clearAuthState();

				const authError: AuthError = {
					type: "auth",
					message: "Failed to refresh token",
					retryable: false,
					timestamp: Date.now(),
				};

				setAuthError(authError);
			}

			setAuthLoading(false);
			setShouldBootstrapRefresh(false);
		},
	});

	const {
		data: healthData,
		// Pending, not loading: a check that waits, as in a hidden tab, has no answer
		// yet, and "no answer" must not read as "the setup is not finished".
		isPending: tenantLoading,
		error: healthError,
		errorUpdatedAt: healthErrorAt,
		refetch: refetchHealth,
	} = useQuery<HealthResponse>({
		queryKey: ["health"],
		queryFn: async () => {
			const baseUrl = client.getConfig().baseUrl || window.location.origin;
			const healthUrl = new URL("/health", baseUrl).toString();

			const response = await fetch(healthUrl, {
				credentials: "include",
				signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
			});

			if (!response.ok) {
				const error: HealthQueryError = new Error(
					`Health check failed with status ${response.status}`,
				);
				error.status = response.status;
				throw error;
			}

			return response.json() as Promise<HealthResponse>;
		},
		retry: (failureCount, error: HealthQueryError) => {
			return (
				failureCount < 3 &&
				error?.status !== 401 &&
				error?.name !== "TimeoutError"
			);
		},
		retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
	});

	const logoutCall = useMutation({
		...logoutMutation({ credentials: "include" }),
	});

	const triggerBootstrapRefresh = useCallback(() => {
		refresh.mutate();
	}, [refresh]);

	useEffect(() => {
		if (
			!shouldBootstrapRefresh ||
			refresh.isPending ||
			!healthData ||
			tokenRef.current
		)
			return;

		if (!healthData.tenant_initialized) {
			setAuthLoading(false);
			setShouldBootstrapRefresh(false);
			return;
		}

		triggerBootstrapRefresh();
	}, [
		healthData,
		refresh.isPending,
		shouldBootstrapRefresh,
		triggerBootstrapRefresh,
	]);

	const { mutateAsync: requestNewToken } = refresh;
	const renewSession = useCallback(async () => {
		try {
			await requestNewToken();
			return true;
		} catch (err) {
			console.error("Error during refresh:", err);

			if (!isSessionEnded(err)) {
				setAuthError({
					type: "token",
					message:
						"Failed to refresh your session. Retrying later may recover automatically.",
					retryable: true,
					timestamp: Date.now(),
				});
				return false;
			}

			tokenRef.current = null;
			clearAuthState();
			// The route guard on /login reads this state, so it must be rendered first.
			flushSync(() => {
				setToken(null);
				setUser(null);
				setShouldBootstrapRefresh(false);
				setAuthError({
					type: "auth",
					message: "Session expired. Please sign in again.",
					retryable: false,
					timestamp: Date.now(),
				});
			});
			navigationController.redirectToRoute(ROUTE_PATHS.LOGIN, true);
			return false;
		}
	}, [clearAuthState, requestNewToken]);

	// Tab refocus or network reconnect: refresh if expired
	useEffect(() => {
		const checkAndRefreshToken = () => {
			if (!token || refresh.isPending) return;

			const claims = jwtDecode<AuthClaims>(token);
			const isExpired = dayjs.unix(claims.exp || 0).isBefore(dayjs());
			if (isExpired) void renewSession();
		};

		const handleVisibilityChange = () => {
			if (document.visibilityState === "visible") {
				checkAndRefreshToken();
			}
		};

		const handleOnline = () => {
			checkAndRefreshToken();
		};

		window.addEventListener("visibilitychange", handleVisibilityChange);
		window.addEventListener("online", handleOnline);

		return () => {
			window.removeEventListener("visibilitychange", handleVisibilityChange);
			window.removeEventListener("online", handleOnline);
		};
	}, [refresh.isPending, renewSession, token]);

	const login = (token: string, claims: AuthClaims) => {
		tokenRef.current = token;
		setToken(token);
		setUser(claims);
		setAuthLoading(false);
		setShouldBootstrapRefresh(false);
		setAuthError(null);

		saveAuthState(claims, token);
	};

	const logout = async () => {
		try {
			await logoutCall.mutateAsync({});
		} catch (error) {
			console.error("Logout API call failed:", error);
		} finally {
			tokenRef.current = null;
			// The route guard on /login reads this state, so it must be rendered first.
			flushSync(() => {
				setToken(null);
				setUser(null);
				setAuthLoading(false);
				setShouldBootstrapRefresh(false);
				setAuthError(null);
			});

			clearAuthState();

			navigationController.redirectToRoute(ROUTE_PATHS.LOGIN);
		}
	};

	const handleSuccessfulAuth = (redirectUrl?: string) => {
		navigationController.handleSuccessfulAuth(redirectUrl);
	};

	const retryAuth = () => {
		setAuthError(null);
		const needsBootstrapRefresh = !tokenRef.current;
		setAuthLoading(needsBootstrapRefresh);
		setShouldBootstrapRefresh(needsBootstrapRefresh);
		void refetchHealth();
	};

	useEffect(() => {
		if (healthError && !tenantLoading) {
			setAuthLoading(false);
			setShouldBootstrapRefresh(false);
		}
	}, [healthError, tenantLoading]);

	// Read from the query, not stored: a render between the failure and a stored
	// error would tell the route guard that the setup is not finished. A later
	// check that fails changes nothing, because the first answer still holds.
	const authError: AuthError | null =
		healthError && !healthData && !tenantLoading
			? {
					type: "tenantservice",
					message:
						healthError.message || "Failed to check tenantservice status",
					retryable: true,
					timestamp: healthErrorAt,
				}
			: sessionError;

	const isAuthenticated = !!user && !!token;
	const isTenantInitialized = healthData?.tenant_initialized || false;

	const authFlowState = authFlowManager.determineAuthState(
		isTenantInitialized,
		isAuthenticated,
		authLoading,
		tenantLoading,
		authError,
	);

	return (
		<AuthContext.Provider
			value={{
				user,
				isAuthenticated,
				token,
				isTenantInitialized,

				authLoading,
				tenantLoading,

				authError,
				retryAuth,

				login,
				logout,
				renewSession,

				authFlowState,

				handleSuccessfulAuth,
			}}
		>
			{children}
		</AuthContext.Provider>
	);
};

export function useAuth() {
	const ctx = useContext(AuthContext);
	if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
	return ctx;
}
