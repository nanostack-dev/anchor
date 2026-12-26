import { QueryClient } from "@tanstack/react-query";

/**
 * Requests run and fail while the browser is offline too. A request that waits
 * for the network has no error, so a page would show its empty state.
 */
export const createQueryClient = () =>
	new QueryClient({
		defaultOptions: {
			queries: { networkMode: "always", refetchOnReconnect: true },
		},
	});
