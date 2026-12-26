import { QueryClient } from "@tanstack/react-query";
import { isMissingRecord } from "./http-query-error";

/**
 * Requests run and fail while the browser is offline too. A request that waits
 * for the network has no error, so a page would show its empty state and a form
 * would stay busy without a word.
 */
export const createQueryClient = () =>
	new QueryClient({
		defaultOptions: {
			queries: {
				networkMode: "always",
				refetchOnReconnect: true,
				retry: (failures, error) => !isMissingRecord(error) && failures < 3,
			},
			mutations: { networkMode: "always" },
		},
	});
