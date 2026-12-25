import { useDebounce } from "@uidotdev/usehooks";
import { useMemo, useState } from "react";
import { useScopeTypes } from "./ResourceTypeSelect";

interface NameAndTypeFiltersOptions {
	productId: string;
	/** The selected types: the source of truth when `onResourceTypesChange` is set, else the first selection. */
	resourceTypes: string[];
	onResourceTypesChange?: (slugs: string[]) => void;
}

/** The name and resource type filters of a table: their state, their part of the search request, and their controls. */
export function useNameAndTypeFilters({
	productId,
	resourceTypes,
	onResourceTypesChange,
}: NameAndTypeFiltersOptions) {
	const [names, setNames] = useState<string[]>([]);
	const debouncedNames = useDebounce(names, 100);
	const [localTypes, setLocalTypes] = useState(resourceTypes);
	const slugs = onResourceTypesChange ? resourceTypes : localTypes;
	const types = useScopeTypes(productId).data ?? [];

	const requestFilter = useMemo(
		() => ({
			names: debouncedNames.length > 0 ? debouncedNames : undefined,
			resource_types: slugs.length > 0 ? slugs : undefined,
		}),
		[debouncedNames, slugs],
	);

	return {
		types,
		requestFilter,
		filtersFor: (items: { name: string }[]) => [
			{
				key: "name",
				label: "Name",
				type: "select" as const,
				value: names,
				options: Array.from(new Set(items.map((item) => item.name))).map(
					(name) => ({ label: name, value: name }),
				),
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
