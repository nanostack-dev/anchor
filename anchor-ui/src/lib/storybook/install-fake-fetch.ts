import { client } from "@/client/client.gen";

/** Sends the generated client's requests to `handle`, and returns the undo. */
export function installFakeFetch(
	handle: (request: Request) => Promise<Response>,
) {
	const previousConfig = client.getConfig();
	client.setConfig({
		baseUrl: window.location.origin,
		fetch: async (input) => {
			if (!(input instanceof Request)) throw new Error("Expected a Request");
			return handle(input);
		},
	});
	return () => {
		client.setConfig({
			...previousConfig,
			fetch: previousConfig.fetch ?? globalThis.fetch.bind(globalThis),
		});
	};
}
