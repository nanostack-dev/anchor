import type { IntegrationInstanceResponse, ProductResponse } from "@/client";
import { client } from "@/client/client.gen";

interface IntegrationBackendOptions {
	product: Pick<ProductResponse, "id" | "name" | "created_at" | "updated_at">;
	instance: IntegrationInstanceResponse;
	created?: boolean;
	onSave?: (body: unknown) => void;
}

/** Answers the integration pages, and lets a story decide when an answer arrives. */
export function mockIntegrationBackend({
	product,
	instance,
	created = true,
	onSave,
}: IntegrationBackendOptions) {
	let stored: IntegrationInstanceResponse | null = created ? instance : null;
	let listAnswer = Promise.resolve();
	let saveAnswer = Promise.resolve();
	let refusesNextSave = false;
	const previous = client.getConfig();
	client.setConfig({
		baseUrl: window.location.origin,
		fetch: async (request) => {
			if (!(request instanceof Request)) throw new Error("Expected Request");
			const path = new URL(request.url).pathname;
			if (path.endsWith("/products/search"))
				return Response.json({ items: [product], total: 1 });
			if (path.endsWith("/integrations") && request.method === "GET") {
				await listAnswer;
				return Response.json({
					items: stored ? [stored] : [],
					count: stored ? 1 : 0,
				});
			}
			if (path.endsWith("/integrations") && request.method === "POST") {
				const body = await request.json();
				onSave?.(body);
				await saveAnswer;
				stored = withoutSecrets(instance, body);
				return Response.json(stored, { status: 201 });
			}
			if (request.method === "PUT" && stored) {
				const body = await request.json();
				onSave?.(body);
				await saveAnswer;
				if (refusesNextSave) {
					refusesNextSave = false;
					return Response.json(
						{ errors: [{ code: "INTERNAL_ERROR", message: "Not saved" }] },
						{ status: 503 },
					);
				}
				stored = withoutSecrets(stored, body);
				return Response.json(stored);
			}
			return Response.json({ items: [] });
		},
	});
	const hold = (assign: (answer: Promise<void>) => void) => {
		let release = () => {};
		assign(
			new Promise<void>((resolve) => {
				release = resolve;
			}),
		);
		return () => release();
	};
	return {
		holdList: () =>
			hold((answer) => {
				listAnswer = answer;
			}),
		holdSave: () =>
			hold((answer) => {
				saveAnswer = answer;
			}),
		refuseNextSave: () => {
			refusesNextSave = true;
		},
		change: (patch: Partial<IntegrationInstanceResponse>) => {
			if (stored) stored = { ...stored, ...patch };
		},
		restore: () => client.setConfig(previous),
	};
}

/** TanStack Query reads again what is on screen when a person comes back to the tab. */
export function returnToTheTab() {
	window.dispatchEvent(new Event("visibilitychange"));
}

function withoutSecrets(
	instance: IntegrationInstanceResponse,
	body: { is_enabled?: boolean; config?: Record<string, unknown> },
): IntegrationInstanceResponse {
	const { password, api_key, ...config } = body.config ?? {};
	return {
		...instance,
		is_enabled: body.is_enabled ?? instance.is_enabled,
		...(instance.public_config
			? { public_config: { ...instance.public_config, ...config } }
			: {}),
	};
}
