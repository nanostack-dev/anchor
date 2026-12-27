import {
	type QueryKey,
	type UseQueryOptions,
	useQuery,
} from "@tanstack/react-query";
import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";
import { useScopeTypes } from "./ResourceTypeSelect";

type Named = { name: string };

interface NameAndTypeFiltersOptions<
	TItem extends Named,
	TQueryKey extends QueryKey,
> {
	productId: string;
	/** The selected types: the source of truth when `onResourceTypesChange` is set, else the first selection. */
	resourceTypes: string[];
	onResourceTypesChange?: (slugs: string[]) => void;
	/** The search of the page, which narrows the names too. */
	fullTextSearch: string | undefined;
	/** Every item that the types and the search leave, on all pages: the names to choose from. */
	everyItemOptions: (
		productId: string,
		resourceTypes: string[] | undefined,
		fullTextSearch: string | undefined,
	) => UseQueryOptions<TItem[], Error, TItem[], TQueryKey>;
}

/** The name and resource type filters of a table: their state, their part of the search request, and their controls. */
export function useNameAndTypeFilters<
	TItem extends Named,
	TQueryKey extends QueryKey,
>({
	productId,
	resourceTypes,
	onResourceTypesChange,
	fullTextSearch,
	everyItemOptions,
}: NameAndTypeFiltersOptions<TItem, TQueryKey>) {
	const [names, setNames] = useState<string[]>([]);
	const debouncedNames = useDebounce(names, 100);
	const [localTypes, setLocalTypes] = useState(resourceTypes);
	const slugs = onResourceTypesChange ? resourceTypes : localTypes;
	const types = useScopeTypes(productId).data ?? [];

	const scope = slugs.length > 0 ? slugs : undefined;
	const [isChoosingNames, setIsChoosingNames] = useState(false);
	const choices = useQuery({
		...everyItemOptions(productId, scope, fullTextSearch),
		enabled: isChoosingNames,
	});
	const offered = choices.data?.map((item) => item.name) ?? [];
	// A chosen name stays in the list when another filter hides it, so it can be cleared.
	const hidden = names.filter((name) => !offered.includes(name));

	const requestFilter = useMemo(
		() => ({
			names: debouncedNames.length > 0 ? debouncedNames : undefined,
			resource_types: scope,
		}),
		[debouncedNames, scope],
	);

	return {
		types,
		requestFilter,
		filters: [
			{
				key: "name",
				label: "Name",
				type: "select" as const,
				value: names,
				options: [...hidden, ...offered].map((name) => ({
					label: name,
					value: name,
				})),
				onOpenChange: setIsChoosingNames,
				loading: choices.isPending,
				failure: choices.isLoadingError
					? {
							message: "The names did not load.",
							onRetry: () => void choices.refetch(),
						}
					: undefined,
				placeholder: "Filter by name",
				multi: true,
			},
			{
				key: "resource_type",
				label: "Resource type",
				type: "select" as const,
				value: slugs,
				options: types.map((type) => ({ label: type.name, value: type.slug })),
				placeholder: "Filter by resource type",
				multi: true,
			},
		],
		applyFilters: (filters: Record<string, string | string[]>) => {
			setNames(Array.isArray(filters.name) ? filters.name : []);
			(onResourceTypesChange ?? setLocalTypes)(
				Array.isArray(filters.resource_type) ? filters.resource_type : [],
			);
		},
	};
}
