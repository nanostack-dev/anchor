import {
	OrganizationStatus,
	type ProductOrganizationResponse,
	type ProductResponse,
	type ProductUserResponse,
	ProductUserStatus,
	type Suspension,
} from "@/client";
import { client } from "@/client/client.gen";

export const SUSPENSION_STORY_PRODUCT_ID = "prd_2Nq8xKf3pLmR";
export const STORY_ADMIN_EMAIL = "admin@anchor.example";
const STAMP = "2026-09-01T09:00:00Z";

export interface SuspensionBackendState {
	users: ProductUserResponse[];
	organizations: ProductOrganizationResponse[];
	members: Record<string, string[]>;
	failingOrganizationIds?: string[];
	failingUserIds?: string[];
}

export interface RecordedChange {
	path: string;
	reason: string;
}

const product: ProductResponse = {
	id: SUSPENSION_STORY_PRODUCT_ID,
	tenant_id: "ten_2Nq8xKf3pLmR",
	name: "Echopoint",
	config: { protected: false, organization_api_keys: { prefix: "echopoint" } },
	created_at: STAMP,
	updated_at: STAMP,
};

export function storyUser(
	id: string,
	email: string,
	overrides: Partial<ProductUserResponse> = {},
): ProductUserResponse {
	return {
		id,
		product_id: SUSPENSION_STORY_PRODUCT_ID,
		email,
		name: null,
		external_id: null,
		status: ProductUserStatus.ACTIVE,
		suspension: null,
		created_at: STAMP,
		updated_at: STAMP,
		...overrides,
	};
}

export function storyOrganization(
	id: string,
	name: string,
	overrides: Partial<ProductOrganizationResponse> = {},
): ProductOrganizationResponse {
	return {
		id,
		product_id: SUSPENSION_STORY_PRODUCT_ID,
		name,
		description: null,
		status: OrganizationStatus.ORGANIZATION_STATUS_ACTIVE,
		suspension: null,
		created_at: STAMP,
		updated_at: STAMP,
		...overrides,
	};
}

export function storySuspension(reason: string): Suspension {
	return {
		reason,
		actor_email: STORY_ADMIN_EMAIL,
		suspended_at: "2026-12-18T14:20:00Z",
	};
}

function errorResponse(status: number, code: string, message: string) {
	return Response.json({ errors: [{ code, message }] }, { status });
}

/**
 * An in-memory stand-in for the Anchor routes the product user and
 * organization tables call, including suspend and reactivate. It changes
 * `state` the way the service does, so a story can assert the next render.
 */
export function createSuspensionBackend(state: SuspensionBackendState) {
	const changes: RecordedChange[] = [];

	function suspensionChange(reason: string, suspend: boolean) {
		return suspend ? storySuspension(reason) : null;
	}

	async function handle(request: Request): Promise<Response> {
		const path = new URL(request.url).pathname;
		const body = (await request.json().catch(() => ({}))) as {
			reason?: string;
			pagination?: { limit?: number; offset?: number; cursor?: string };
		};

		if (path === "/v1/products/search") {
			return Response.json({ items: [product], total: 1, count: 1 });
		}
		if (path.endsWith("/product-users/search")) {
			return Response.json({
				items: state.users,
				total: state.users.length,
				count: state.users.length,
			});
		}
		const userOrganizations = path.match(
			/\/product-users\/([^/]+)\/organizations\/search$/,
		);
		if (userOrganizations) {
			const memberOf = state.organizations.filter((organization) =>
				(state.members[organization.id] ?? []).includes(userOrganizations[1]),
			);
			const start = Number(body.pagination?.cursor ?? 0);
			const limit = body.pagination?.limit ?? 10;
			const items = memberOf
				.slice(start, start + limit)
				.map((organization) => ({
					organization: {
						id: organization.id,
						name: organization.name,
						status: organization.status,
					},
					role: null,
					joined_at: STAMP,
				}));
			const next = start + items.length;
			return Response.json({
				items,
				total: memberOf.length,
				count: items.length,
				next_cursor: next < memberOf.length ? String(next) : undefined,
			});
		}
		if (path.endsWith("/organizations/search")) {
			const start = Number(
				body.pagination?.cursor ?? body.pagination?.offset ?? 0,
			);
			const limit = body.pagination?.limit ?? 10;
			const items = state.organizations.slice(start, start + limit);
			const next = start + items.length;
			return Response.json({
				items,
				total: state.organizations.length,
				count: items.length,
				next_cursor:
					next < state.organizations.length ? String(next) : undefined,
			});
		}
		const members = path.match(/\/organizations\/([^/]+)\/members\/search$/);
		if (members) {
			const ids = state.members[members[1]] ?? [];
			const limit = body.pagination?.limit ?? 10;
			const items = ids.slice(0, limit).map((id) => {
				const user = state.users.find((candidate) => candidate.id === id);
				return {
					product_user_id: id,
					email: user?.email ?? `${id}@example.com`,
					role: null,
					joined_at: STAMP,
				};
			});
			return Response.json({ items, total: ids.length, count: items.length });
		}
		const userChange = path.match(
			/\/product-users\/([^/]+)\/(suspend|reactivate)$/,
		);
		if (userChange) {
			const [, id, action] = userChange;
			changes.push({ path, reason: body.reason ?? "" });
			if (state.failingUserIds?.includes(id)) {
				return errorResponse(503, "UNAVAILABLE", "Anchor is unavailable.");
			}
			const suspend = action === "suspend";
			state.users = state.users.map((user) =>
				user.id === id
					? {
							...user,
							status: suspend
								? ProductUserStatus.SUSPENDED
								: ProductUserStatus.ACTIVE,
							suspension: suspensionChange(body.reason ?? "", suspend),
						}
					: user,
			);
			return Response.json(state.users.find((user) => user.id === id));
		}
		const organizationChange = path.match(
			/\/organizations\/([^/]+)\/(suspend|reactivate)$/,
		);
		if (organizationChange) {
			const [, id, action] = organizationChange;
			changes.push({ path, reason: body.reason ?? "" });
			if (state.failingOrganizationIds?.includes(id)) {
				return errorResponse(503, "UNAVAILABLE", "Anchor is unavailable.");
			}
			const suspend = action === "suspend";
			state.organizations = state.organizations.map((organization) =>
				organization.id === id
					? {
							...organization,
							status: suspend
								? OrganizationStatus.ORGANIZATION_STATUS_SUSPENDED
								: OrganizationStatus.ORGANIZATION_STATUS_ACTIVE,
							suspension: suspensionChange(body.reason ?? "", suspend),
						}
					: organization,
			);
			return Response.json(
				state.organizations.find((organization) => organization.id === id),
			);
		}
		return errorResponse(404, "NOT_FOUND", `No fake for ${path}`);
	}

	return {
		state,
		changes,
		install() {
			const previousConfig = client.getConfig();
			client.setConfig({
				baseUrl: window.location.origin,
				fetch: async (input) => {
					if (!(input instanceof Request))
						throw new Error("Expected a Request");
					return handle(input);
				},
			});
			return () => {
				client.setConfig({
					...previousConfig,
					fetch: previousConfig.fetch ?? globalThis.fetch.bind(globalThis),
				});
			};
		},
	};
}
