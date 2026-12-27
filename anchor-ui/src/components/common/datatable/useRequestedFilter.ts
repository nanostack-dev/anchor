import {
	type QueryKey,
	type UseQueryOptions,
	useQuery,
} from "@tanstack/react-query";
import { useDebounce } from "@uidotdev/usehooks";
import { useEffect, useRef, useState } from "react";
import {
	type FilterChoices,
	type FilterOption,
	matchesOption,
} from "./filter-choices";

const TABLE_DELAY_MS = 100;
const SEARCH_DELAY_MS = 300;

/** The chosen values of one filter, and `requested`: the same for the search of the table, or undefined when nothing is chosen. */
export function useChosenValues() {
	const [values, setValues] = useState<string[]>([]);
	const settled = useDebounce(values, TABLE_DELAY_MS);
	return {
		values,
		requested: settled.length > 0 ? settled : undefined,
		choose: (chosen: string | string[] | undefined) =>
			setValues(Array.isArray(chosen) ? chosen : []),
	};
}

interface RequestedFilterOptions<TAnswer, TQueryKey extends QueryKey> {
	key: string;
	label: string;
	/** What the options are, for the failure: "The emails did not load." */
	plural: string;
	chosen: string[];
	/** The options without the choice of this filter. `typed` is always empty unless `serverSearch` is set. */
	choices: (
		typed: string,
	) => UseQueryOptions<TAnswer, Error, FilterChoices, TQueryKey>;
	/** Set when the API finds the options that a person types. Says what it finds them by: "email or name". */
	serverSearch?: string;
}

/**
 * A filter of `AnchorDataTable` that offers records. It reads them with a
 * request of its own while it is open, without its own choice, so the others
 * stay after a choice. A chosen value stays too when the request does not hold
 * it, so it can be cleared.
 */
export function useRequestedFilter<TAnswer, TQueryKey extends QueryKey>({
	key,
	label,
	plural,
	chosen,
	choices,
	serverSearch,
}: RequestedFilterOptions<TAnswer, TQueryKey>) {
	const [isOpen, setIsOpen] = useState(false);
	const [text, setText] = useState("");
	const typed = text.trim();
	const settled = useDebounce(typed, SEARCH_DELAY_MS);
	const asked = typed === "" ? "" : settled;
	const answer = useQuery({ ...choices(asked), enabled: isOpen });
	const isSearching = typed !== asked || answer.isPlaceholderData;

	const offered = answer.data?.options ?? [];
	const seen = useRef(new Map<string, FilterOption>());
	useEffect(() => {
		for (const option of answer.data?.options ?? [])
			seen.current.set(option.value, option);
	}, [answer.data]);

	const offeredValues = new Set(offered.map((option) => option.value));
	const others = chosen
		.filter((value) => !offeredValues.has(value))
		.map((value) => seen.current.get(value) ?? { label: value, value })
		.filter((option) => matchesOption(option, typed));
	const listed = isSearching
		? offered.filter((option) => matchesOption(option, typed))
		: offered;
	const options = [
		...new Map(
			[...others, ...listed].map((option) => [option.value, option]),
		).values(),
	];

	return {
		key,
		label,
		type: "select" as const,
		value: chosen,
		options,
		onOpenChange: setIsOpen,
		loading: answer.isPending || isSearching,
		failure:
			answer.isLoadingError && !isSearching
				? {
						message: `The ${plural} did not load.`,
						onRetry: () => void answer.refetch(),
					}
				: undefined,
		serverSearch: serverSearch
			? {
					onChange: setText,
					by: serverSearch,
					shown: offered.length,
					total: answer.data?.total ?? 0,
				}
			: undefined,
		multi: true,
	};
}
