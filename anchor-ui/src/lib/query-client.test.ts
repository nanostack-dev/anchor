import { MutationObserver, onlineManager } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { HttpQueryError } from "./http-query-error";
import { createQueryClient } from "./query-client";

afterEach(() => {
	onlineManager.setOnline(true);
	vi.useRealTimers();
});

it("sends a change while the browser is offline, so its failure is reported", async () => {
	onlineManager.setOnline(false);
	const change = new MutationObserver(createQueryClient(), {
		mutationFn: () => Promise.reject(new TypeError("Failed to fetch")),
	});

	await expect(change.mutate()).rejects.toThrow("Failed to fetch");
});

it("asks once for a record that is not there, and again when the read failed", async () => {
	vi.useFakeTimers();
	const reads = async (status: number) => {
		const read = vi.fn(() => Promise.reject(new HttpQueryError(status, "")));
		const answer = createQueryClient()
			.fetchQuery({
				queryKey: [status],
				queryFn: read,
				retry: createQueryClient().getDefaultOptions().queries?.retry,
			})
			.catch(() => {});
		await vi.runAllTimersAsync();
		await answer;
		return read.mock.calls.length;
	};

	expect(await reads(404)).toBe(1);
	expect(await reads(500)).toBe(4);
});
