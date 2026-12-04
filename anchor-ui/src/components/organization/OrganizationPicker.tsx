import { searchProductOrganizationsOptions } from "@/client/@tanstack/react-query.gen";
import { useProduct } from "@/context/product/ProductContext";
import { Field, Select } from "@nanostackorg/design-system";
import { useQuery } from "@tanstack/react-query";

interface OrganizationPickerProps {
	value: string;
	onValueChange: (organizationId: string) => void;
}

/** Chooses one organization of the selected product. */
export function OrganizationPicker({
	value,
	onValueChange,
}: OrganizationPickerProps) {
	const { currentProduct } = useProduct();
	const { data, isLoading } = useQuery({
		...searchProductOrganizationsOptions({
			path: { product_id: currentProduct?.id as string },
			body: { pagination: { limit: 100, offset: 0 } },
		}),
		enabled: !!currentProduct?.id,
	});
	const organizations = data?.items ?? [];

	return (
		<div className="max-w-sm">
			<Field label="Organization">
				<Select
					items={organizations.map((organization) => ({
						value: organization.id,
						label: organization.name,
					}))}
					value={value || null}
					onValueChange={onValueChange}
					disabled={isLoading || organizations.length === 0}
					width="fill"
					placeholder={
						isLoading
							? "Loading organizations..."
							: organizations.length === 0
								? "No organizations found"
								: "Select an organization..."
					}
				/>
			</Field>
		</div>
	);
}
