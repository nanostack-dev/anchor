import type {
	IntegrationInstanceListResponse,
	IntegrationInstanceResponse,
} from "@/client";
import { listIntegrationInstancesQueryKey } from "@/client/@tanstack/react-query.gen";
import { storeSaved } from "@/lib/store-saved";
import type { QueryClient } from "@tanstack/react-query";

export function storeSavedInstance(
	queryClient: QueryClient,
	saved: IntegrationInstanceResponse,
) {
	return storeSaved<IntegrationInstanceListResponse>(
		queryClient,
		listIntegrationInstancesQueryKey({
			path: { product_id: saved.product_id },
		}),
		(list) => {
			const others = (list?.items ?? []).filter((item) => item.id !== saved.id);
			return { items: [...others, saved], count: others.length + 1 };
		},
	);
}
