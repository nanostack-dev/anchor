import { zKsuid } from "@/client/zod.gen";
import {
	type UseQueryOptions,
	hashKey,
	queryOptions,
} from "@tanstack/react-query";

export type FilterOption = {
	label: string;
	value: string;
	description?: string;
};

export function matchesOption(option: FilterOption, text: string) {
	const query = text.trim().toLowerCase();
	return [option.label, option.value, option.description ?? ""].some((part) =>
		part.toLowerCase().includes(query),
	);
}

/** The options that an answer holds, and how many there are in all. */
export interface FilterChoices {
	options: FilterOption[];
	total: number;
}

const PAGE_SIZE = 100;

interface ChoicesPage<TItem> {
	items: TItem[];
	total: number;
	next_cursor?: string;
}

interface ChoicesRequest {
	pagination: { limit: number; cursor?: string };
	full_text_search?: string;
}

interface ChoicesSource<TItem> {
	/** Names the list and what narrows it. `_id` is the generated id of the search, so invalidating that id refreshes the choices with the table. `field` keeps two filters of one list apart: a part that is undefined does not count in a query key. */
	scope: { _id: string; field: string; [part: string]: unknown };
	/** The search of the page, which narrows the choices too. */
	pageSearch: string | undefined;
	search: (
		request: ChoicesRequest,
		signal: AbortSignal,
	) => Promise<{ data: ChoicesPage<TItem> }>;
	toOption: (item: TItem) => FilterOption;
}

/** For a list that is short enough to read whole: every item, on all pages. The filter searches them itself. */
export function everyChoice<TItem>({
	scope,
	pageSearch,
	search,
	toOption,
}: ChoicesSource<TItem>) {
	return queryOptions({
		queryKey: [scope, "every-choice", pageSearch] as const,
		queryFn: async ({ signal }): Promise<FilterChoices> => {
			const options: FilterOption[] = [];
			let cursor: string | undefined;
			do {
				const { data } = await search(
					{
						pagination: { limit: PAGE_SIZE, cursor },
						full_text_search: pageSearch,
					},
					signal,
				);
				options.push(...data.items.map(toOption));
				cursor = data.next_cursor;
			} while (cursor);
			return { options, total: options.length };
		},
	});
}

/**
 * For a list that can be too long to read whole: the first page of what the
 * API finds for `typed`. The API takes one search text, so what a person types
 * in the filter takes the place of the search of the page.
 */
export function searchedChoices<TItem>(
	{ scope, pageSearch, search, toOption }: ChoicesSource<TItem>,
	typed: string,
): UseQueryOptions<
	FilterChoices,
	Error,
	FilterChoices,
	readonly [ChoicesSource<TItem>["scope"], "choices", string]
> {
	const narrowed = { ...scope, pageSearch };
	return {
		queryKey: [narrowed, "choices", typed],
		queryFn: async ({ signal }) => {
			const { data } = await search(
				{
					pagination: { limit: PAGE_SIZE },
					full_text_search: typed || pageSearch,
				},
				signal,
			);
			return { options: data.items.map(toOption), total: data.total };
		},
		placeholderData: (previous, query) =>
			query && hashKey([query.queryKey[0]]) === hashKey([narrowed])
				? previous
				: undefined,
	};
}

/** The text search of the API reads no ID, but its `ids` filter finds a whole one. */
export function byTextOrWholeId(text: string | undefined) {
	return text !== undefined && zKsuid.safeParse(text).success
		? { ids: [text] }
		: { full_text_search: text };
}
