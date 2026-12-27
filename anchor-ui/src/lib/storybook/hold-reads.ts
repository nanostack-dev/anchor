import { client } from "@/client/client.gen";

/** From now on a read of this path answers only after the returned call. The story's own cleanup restores the client. */
export function holdReads(pathEnd: string) {
	let release = () => {};
	const released = new Promise<void>((resolve) => {
		release = resolve;
	});
	const answer = client.getConfig().fetch ?? fetch;
	client.setConfig({
		fetch: (input, init) => {
			const request =
				input instanceof Request ? input : new Request(input, init);
			const isHeld =
				request.method === "GET" &&
				new URL(request.url).pathname.endsWith(pathEnd);
			return isHeld ? released.then(() => answer(request)) : answer(request);
		},
	});
	return release;
}
