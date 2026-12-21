import type { QueryClient } from "@tanstack/react-query";

const AFFECTED_QUERY_IDS = new Set([
	"searchProductUsers",
	"searchProductOrganizations",
	"getProductOrganization",
	"searchOrganizationLicenses",
	"getOrganizationLicense",
]);

export function invalidateSuspensionQueries(queryClient: QueryClient) {
	return queryClient.invalidateQueries({
		predicate: (query) =>
			AFFECTED_QUERY_IDS.has(
				(query.queryKey[0] as { _id?: string } | undefined)?._id ?? "",
			),
	});
}
