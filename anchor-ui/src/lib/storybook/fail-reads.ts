import { client } from "@/client/client.gen";
import { expect, waitFor } from "storybook/test";

/**
 * From now on a read of this path answers 503. The story's own cleanup restores
 * the client. The returned function comes back to the browser tab, which reads
 * again, and waits until the page has shown what that failure changes.
 */
export function failReads(pathEnd: string) {
	const answer = client.getConfig().fetch ?? fetch;
	let failures = 0;
	client.setConfig({
		fetch: async (input, init) => {
			const request =
				input instanceof Request ? input : new Request(input, init);
			const { pathname } = new URL(request.url);
			const isRead = request.method === "GET" || pathname.endsWith("/search");
			if (!isRead || !pathname.endsWith(pathEnd)) return answer(request);
			failures += 1;
			return new Response(null, { status: 503 });
		},
	});
	return async function comeBackToTheTab() {
		window.dispatchEvent(new Event("visibilitychange"));
		await waitFor(() => expect(failures).toBeGreaterThan(0));
		await new Promise((resolve) => setTimeout(resolve, 200));
	};
}
