import {
	OrganizationStatus,
	searchOrganizationMembers,
	searchUserOrganizations,
} from "@/client";
import { useQuery } from "@tanstack/react-query";

export const SOLE_MEMBER_SCAN_LIMIT = 200;
const ORGANIZATION_PAGE_SIZE = 100;
const MEMBER_LOOKUP_CONCURRENCY = 8;

export interface SoleMemberOrganization {
	id: string;
	name: string;
}

export interface SoleMemberOrganizations {
	organizations: SoleMemberOrganization[];
	scanned: number;
	total: number;
}

async function listUserOrganizations(productId: string, productUserId: string) {
	const organizations: (SoleMemberOrganization & { status: string })[] = [];
	let cursor: string | undefined;
	let total = 0;
	do {
		const { data } = await searchUserOrganizations({
			path: { product_id: productId, product_user_id: productUserId },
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
		organizations.push(
			...data.items.map(({ organization }) => ({
				id: organization.id,
				name: organization.name,
				status: organization.status,
			})),
		);
		total = data.total;
		cursor = data.next_cursor;
	} while (cursor && organizations.length < SOLE_MEMBER_SCAN_LIMIT);
	return { organizations, total };
}

async function hasOneMember(productId: string, organizationId: string) {
	const { data } = await searchOrganizationMembers({
		path: { product_id: productId, organization_id: organizationId },
		body: { pagination: { limit: 1 } },
		throwOnError: true,
	});
	return data.total === 1;
}

async function findSoleMemberOrganizations(
	productId: string,
	productUserId: string,
): Promise<SoleMemberOrganizations> {
	const { organizations, total } = await listUserOrganizations(
		productId,
		productUserId,
	);
	const candidates = organizations.filter(
		(organization) =>
			organization.status !== OrganizationStatus.ORGANIZATION_STATUS_SUSPENDED,
	);
	const soleMember: SoleMemberOrganization[] = [];
	for (
		let start = 0;
		start < candidates.length;
		start += MEMBER_LOOKUP_CONCURRENCY
	) {
		const batch = candidates.slice(start, start + MEMBER_LOOKUP_CONCURRENCY);
		const results = await Promise.all(
			batch.map((organization) => hasOneMember(productId, organization.id)),
		);
		batch.forEach(({ id, name }, index) => {
			if (results[index]) soleMember.push({ id, name });
		});
	}
	return { organizations: soleMember, scanned: organizations.length, total };
}

/**
 * The organizations of a product where this user is the only member: the
 * user's active organizations (up to SOLE_MEMBER_SCAN_LIMIT) whose member
 * count is one.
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
