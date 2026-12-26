import { client } from "@/client/client.gen";

/** From now on a read of this path does not answer. The story's own cleanup restores the client. */
export function holdReads(pathEnd: string) {
	const answer = client.getConfig().fetch ?? fetch;
	client.setConfig({
		fetch: (input, init) => {
			const request =
				input instanceof Request ? input : new Request(input, init);
			const isHeld =
				request.method === "GET" &&
				new URL(request.url).pathname.endsWith(pathEnd);
			return isHeld ? new Promise(() => {}) : answer(request);
		},
	});
}
