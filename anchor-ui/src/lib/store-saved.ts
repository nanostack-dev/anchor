import type { QueryClient, QueryKey, Updater } from "@tanstack/react-query";

/**
 * Puts the answer to a save in the cache, so no screen shows the value from
 * before it. A read that started before the save is dropped.
 */
export async function storeSaved<Data>(
	queryClient: QueryClient,
	queryKey: QueryKey,
	saved: Updater<Data | undefined, Data | undefined>,
) {
	await queryClient.cancelQueries({ queryKey });
	queryClient.setQueryData<Data>(queryKey, saved);
}
