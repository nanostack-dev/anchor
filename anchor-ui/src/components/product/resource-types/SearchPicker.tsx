import { Combobox } from "@/components/common/Combobox";
import {
	Button,
	type ComboboxOption,
	Inline,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

export const SEARCH_PAGE = 20;
const SEARCH_DELAY_MS = 250;

function useDebounced(value: string) {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setSettled(value), SEARCH_DELAY_MS);
		return () => clearTimeout(timer);
	}, [value]);
	return settled;
}

export interface SearchPickerProps<T> {
	id: string;
	placeholder: string;
	value: T | null;
	onChange: (value: T | null) => void;
	queryKey: readonly unknown[];
	search: (term: string, signal: AbortSignal) => Promise<T[]>;
	itemKey: (item: T) => string;
	itemLabel: (item: T) => string;
	itemDetail?: (item: T) => string | undefined;
	itemBlocked?: (item: T) => string | undefined;
	noMatch: string;
	nothing: string;
	failure: string;
	disabled?: boolean;
}

export function SearchPicker<T>({
	id,
	placeholder,
	value,
	onChange,
	queryKey,
	search,
	itemKey,
	itemLabel,
	itemDetail,
	itemBlocked,
	noMatch,
	nothing,
	failure,
	disabled,
}: SearchPickerProps<T>) {
	const [term, setTerm] = useState("");
	// Field's Combobox reports the chosen label as input text, before `value` updates and when a search is given up; it is no search.
	const chosenLabel = useRef<string | null>(null);
	const settled = useDebounced(term.trim());
	const results = useQuery({
		queryKey: [...queryKey, settled],
		queryFn: ({ signal }) => search(settled, signal),
		enabled: !disabled,
		placeholderData: keepPreviousData,
	});
	// Until then the list still shows the answer to the search before.
	const isSearching =
		term.trim() !== settled || results.isPending || results.isPlaceholderData;
	const items = useMemo(() => {
		const found = results.data ?? [];
		// A search lists what it found, so an empty or failed one says so.
		const isListed =
			!value || found.some((item) => itemKey(item) === itemKey(value));
		return isListed || settled ? found : [value, ...found];
	}, [results.data, value, itemKey, settled]);
	const options = useMemo(
		() =>
			items.map((item): ComboboxOption => {
				const blocked = itemBlocked?.(item);
				return {
					value: itemKey(item),
					label: itemLabel(item),
					description: blocked ?? itemDetail?.(item),
					disabled: Boolean(blocked),
				};
			}),
		[items, itemKey, itemLabel, itemBlocked, itemDetail],
	);
	const emptyCatalog =
		!disabled &&
		!isSearching &&
		results.isSuccess &&
		settled === "" &&
		!results.data.length;

	return (
		<Stack gap={2}>
			<Combobox
				id={id}
				placeholder={placeholder}
				items={options}
				clientFilter={false}
				value={value ? itemKey(value) : null}
				selectedOption={
					value ? { value: itemKey(value), label: itemLabel(value) } : undefined
				}
				disabled={disabled}
				emptyText={
					isSearching
						? "Searching…"
						: results.isError
							? failure
							: settled
								? noMatch
								: nothing
				}
				onValueChange={(next) => {
					const chosen =
						next === null
							? null
							: (items.find((item) => itemKey(item) === next) ?? null);
					chosenLabel.current = chosen ? itemLabel(chosen) : null;
					setTerm("");
					onChange(chosen);
				}}
				onInputValueChange={(next) => {
					const isChoice =
						next === chosenLabel.current ||
						(value !== null && next === itemLabel(value));
					if (!isChoice) chosenLabel.current = null;
					setTerm(isChoice ? "" : next);
				}}
			/>
			{results.isError && (
				<Inline gap={3}>
					<Text tone="critical" size="sm">
						{failure}
					</Text>
					<Button size="sm" onClick={() => results.refetch()}>
						Try again
					</Button>
				</Inline>
			)}
			{emptyCatalog && (
				<Text tone="muted" size="sm">
					{nothing}
				</Text>
			)}
		</Stack>
	);
}
