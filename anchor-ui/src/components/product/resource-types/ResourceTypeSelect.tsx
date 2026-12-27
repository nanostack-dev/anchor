import type { ProductResourceTypeResponse } from "@/client";
import {
	searchProductResourceTypesOptions,
	searchProductResourceTypesQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { Combobox } from "@/components/common/Combobox";
import { Button, Stack, Text } from "@nanostackorg/design-system";
import { useQuery } from "@tanstack/react-query";

import { type ScopeType, treeOrder } from "./resource-type-scope";

// A product has at most 50 resource types besides organization, so one page
// of 100 holds every type.
const RESOURCE_TYPE_PAGE = 100;

const resourceTypesSearch = (productId: string) => ({
	path: { product_id: productId },
	body: { pagination: { limit: RESOURCE_TYPE_PAGE } },
});

export function resourceTypesQueryKey(productId: string) {
	return searchProductResourceTypesQueryKey(resourceTypesSearch(productId));
}

export function useResourceTypes(productId: string) {
	return useQuery({
		...searchProductResourceTypesOptions(resourceTypesSearch(productId)),
		select: (data): ProductResourceTypeResponse[] => data.items,
	});
}

/** The product's resource types in tree order: Organization first, then top down. */
export function useScopeTypes(productId: string) {
	return useQuery({
		...searchProductResourceTypesOptions(resourceTypesSearch(productId)),
		select: (data): ScopeType[] => treeOrder(data.items),
	});
}

interface ResourceTypeSelectProps {
	id?: string;
	productId: string;
	value: string;
	/** Called with the chosen slug, or "" when the person clears the field. */
	onChange: (slug: string) => void;
	disabled?: boolean;
	placeholder?: string;
}

export function ResourceTypeSelect({
	id,
	productId,
	value,
	onChange,
	disabled,
	placeholder = "Choose a resource type",
}: ResourceTypeSelectProps) {
	const {
		data: types = [],
		isPending,
		isLoadingError,
		refetch,
	} = useScopeTypes(productId);
	const items = types.map((type) => ({ value: type.slug, label: type.name }));

	return (
		<Stack gap={2}>
			<Combobox
				id={id}
				aria-label="Resource type"
				items={items}
				value={value || null}
				onValueChange={(next) => onChange(next ?? "")}
				placeholder={
					isPending
						? "Loading resource types"
						: isLoadingError
							? "Couldn't load resource types"
							: placeholder
				}
				emptyText="No resource types match"
				disabled={disabled || isPending || isLoadingError}
			/>
			{isLoadingError && (
				<Stack gap={2} align="start">
					<Text tone="critical" size="sm">
						Anchor didn't return the resource types.
					</Text>
					<Button size="sm" onClick={() => refetch()}>
						Try again
					</Button>
				</Stack>
			)}
		</Stack>
	);
}
