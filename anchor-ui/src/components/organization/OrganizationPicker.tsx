import {
	type ProductOrganizationResponse,
	searchProductOrganizations,
} from "@/client";
import {
	SEARCH_PAGE,
	SearchPicker,
} from "@/components/product/resource-types/SearchPicker";
import { useProduct } from "@/context/product/ProductContext";
import { Field } from "@nanostackorg/design-system";

interface OrganizationPickerProps {
	value: ProductOrganizationResponse | null;
	onValueChange: (organization: ProductOrganizationResponse | null) => void;
}

/** Chooses one organization of the selected product, found by its name. */
export function OrganizationPicker({
	value,
	onValueChange,
}: OrganizationPickerProps) {
	const { currentProduct } = useProduct();
	const productId = currentProduct?.id ?? "";

	return (
		<div className="max-w-sm">
			<Field label="Organization">
				<SearchPicker<ProductOrganizationResponse>
					id="organization-picker"
					placeholder="Search organizations"
					value={value}
					onChange={onValueChange}
					disabled={!productId}
					queryKey={["organization-picker", productId]}
					search={async (term, signal) => {
						const { data } = await searchProductOrganizations({
							path: { product_id: productId },
							body: {
								full_text_search: term || undefined,
								sort_by: "name",
								pagination: { limit: SEARCH_PAGE },
							},
							signal,
							throwOnError: true,
						});
						return data.items;
					}}
					itemKey={(organization) => organization.id}
					itemLabel={(organization) => organization.name}
					noMatch="No organization matches."
					nothing="This product has no organizations yet."
					failure="The organizations did not load."
				/>
			</Field>
		</div>
	);
}
