export interface StorySearchBody {
	pagination?: { limit?: number; offset?: number; cursor?: string };
	full_text_search?: string;
	filter?: Record<string, string[] | undefined>;
}

/**
 * What a `POST .../search` route answers: the page asked for of the items that
 * the text and every filter keep. `filters` maps a filter of the request to the
 * value of an item it compares.
 */
export function searchAnswer<T>(
	items: T[],
	body: StorySearchBody,
	fields: {
		text: (item: T) => (string | null | undefined)[];
		filters: Record<string, (item: T) => string>;
	},
) {
	const text = (body.full_text_search ?? "").toLowerCase();
	const found = items.filter(
		(item) =>
			fields
				.text(item)
				.some((value) => (value ?? "").toLowerCase().includes(text)) &&
			Object.entries(fields.filters).every(([name, compared]) => {
				const wanted = body.filter?.[name];
				return !wanted?.length || wanted.includes(compared(item));
			}),
	);
	const start = Number(body.pagination?.cursor ?? body.pagination?.offset ?? 0);
	const page = found.slice(start, start + (body.pagination?.limit ?? 10));
	const next = start + page.length;
	return Response.json({
		items: page,
		total: found.length,
		count: page.length,
		next_cursor: next < found.length ? String(next) : undefined,
	});
}
