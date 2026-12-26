import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { storeSaved } from "./store-saved";

const queryKey = ["draft"];

it("drops a read that started before the save", async () => {
	const queryClient = new QueryClient();
	queryClient.setQueryData(queryKey, "before");
	let answerRead!: (value: string) => void;
	const read = queryClient
		.fetchQuery({
			queryKey,
			queryFn: () =>
				new Promise<string>((resolve) => {
					answerRead = resolve;
				}),
		})
		.catch(() => {});

	await storeSaved(queryClient, queryKey, "saved");
	answerRead("before");
	await read;

	expect(queryClient.getQueryData(queryKey)).toBe("saved");
});
