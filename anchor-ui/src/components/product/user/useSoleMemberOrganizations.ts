import {
	OrganizationStatus,
	type ProductOrganizationResponse,
	searchOrganizationMembers,
	searchProductOrganizations,
} from "@/client";
import { useQuery } from "@tanstack/react-query";

export const SOLE_MEMBER_SCAN_LIMIT = 200;
const ORGANIZATION_PAGE_SIZE = 100;
const MEMBER_LOOKUP_CONCURRENCY = 8;

export interface SoleMemberOrganizations {
	organizations: ProductOrganizationResponse[];
	scanned: number;
	total: number;
}

async function listOrganizationsToScan(productId: string) {
	const organizations: ProductOrganizationResponse[] = [];
	let cursor: string | undefined;
	let total = 0;
	do {
		const { data } = await searchProductOrganizations({
			path: { product_id: productId },
			body: {
				pagination: {
					limit: Math.min(
						ORGANIZATION_PAGE_SIZE,
						SOLE_MEMBER_SCAN_LIMIT - organizations.length,
					),
					cursor,
				},
			},
			throwOnError: true,
		});
		organizations.push(...data.items);
		total = data.total;
		cursor = data.next_cursor;
	} while (cursor && organizations.length < SOLE_MEMBER_SCAN_LIMIT);
	return { organizations, total };
}

async function isOnlyMember(
	productId: string,
	organizationId: string,
	productUserId: string,
) {
	const { data } = await searchOrganizationMembers({
		path: { product_id: productId, organization_id: organizationId },
		body: { pagination: { limit: 2 } },
		throwOnError: true,
	});
	return data.total === 1 && data.items[0]?.product_user_id === productUserId;
}

async function findSoleMemberOrganizations(
	productId: string,
	productUserId: string,
): Promise<SoleMemberOrganizations> {
	const { organizations, total } = await listOrganizationsToScan(productId);
	const candidates = organizations.filter(
		(organization) =>
			organization.status !== OrganizationStatus.ORGANIZATION_STATUS_SUSPENDED,
	);
	const soleMember: ProductOrganizationResponse[] = [];
	for (
		let start = 0;
		start < candidates.length;
		start += MEMBER_LOOKUP_CONCURRENCY
	) {
		const batch = candidates.slice(start, start + MEMBER_LOOKUP_CONCURRENCY);
		const results = await Promise.all(
			batch.map((organization) =>
				isOnlyMember(productId, organization.id, productUserId),
			),
		);
		batch.forEach((organization, index) => {
			if (results[index]) soleMember.push(organization);
		});
	}
	return { organizations: soleMember, scanned: organizations.length, total };
}

/**
 * The organizations of a product where this user is the only member. A
 * platform session cannot list a user's organizations, so this reads the
 * product's organizations (up to SOLE_MEMBER_SCAN_LIMIT) and asks each for
 * its member count.
 */
export function useSoleMemberOrganizations(
	productId: string,
	productUserId: string,
	enabled: boolean,
) {
	return useQuery({
		queryKey: [
			{ _id: "soleMemberOrganizations", productId, productUserId },
		] as const,
		queryFn: () => findSoleMemberOrganizations(productId, productUserId),
		enabled,
		staleTime: 0,
		gcTime: 0,
	});
}
