import {
	useChosenValues,
	useRequestedFilter,
} from "@/components/common/datatable/useRequestedFilter";
import type { QueryKey, UseQueryOptions } from "@tanstack/react-query";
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
	const names = useChosenValues();
	const [localTypes, setLocalTypes] = useState(resourceTypes);
	const slugs = onResourceTypesChange ? resourceTypes : localTypes;
	const types = useScopeTypes(productId).data ?? [];

	const scope = slugs.length > 0 ? slugs : undefined;
	const nameFilter = useRequestedFilter({
		key: "name",
		label: "Name",
		plural: "names",
		chosen: names.values,
		choices: () => ({
			...everyItemOptions(productId, scope, fullTextSearch),
			select: (items: TItem[]) => ({
				options: items.map(({ name }) => ({ label: name, value: name })),
				total: items.length,
			}),
		}),
	});

	const requestFilter = useMemo(
		() => ({
			names: names.requested,
			resource_types: scope,
		}),
		[names.requested, scope],
	);

	return {
		types,
		requestFilter,
		filters: [
			nameFilter,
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
			names.choose(filters.name);
			(onResourceTypesChange ?? setLocalTypes)(
				Array.isArray(filters.resource_type) ? filters.resource_type : [],
			);
		},
	};
}
