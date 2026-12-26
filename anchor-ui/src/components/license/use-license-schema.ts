import { getLicenseSchema } from "@/client";
import { getLicenseSchemaQueryKey } from "@/client/@tanstack/react-query.gen";
import { isHttpQueryError, unwrapQuery } from "@/lib/http-query-error";
import { useQuery } from "@tanstack/react-query";

/**
 * Raw (non-throwing) SDK call, not getLicenseSchemaOptions(): that helper's
 * throwOnError mode loses the HTTP status once a 404 body does not parse as an
 * ApiErrorResponse, and only the status tells "no schema declared yet", the one
 * 404 this route documents, from a schema that did not load.
 */
export function useLicenseSchemaQuery(productId: string | undefined) {
	const path = { product_id: productId ?? "" };
	const query = useQuery({
		queryKey: getLicenseSchemaQueryKey({ path }),
		queryFn: () => unwrapQuery(getLicenseSchema({ path })),
		enabled: !!productId,
		retry: false,
	});
	const notDeclared =
		isHttpQueryError(query.error) && query.error.status === 404;
	return { ...query, failed: query.isLoadingError && !notDeclared };
}
