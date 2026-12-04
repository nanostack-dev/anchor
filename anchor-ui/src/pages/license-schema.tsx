import { Page } from "@/components/common/Page";
import { LicenseSchemaPanel } from "@/components/license/LicenseSchemaPanel";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState } from "@nanostackorg/design-system";

export default function LicenseSchemaPage() {
	const { currentProduct } = useProduct();

	return (
		<Page
			title="License Schema"
			description="Every field a license may carry for this product: its type and validation rules."
		>
			{currentProduct ? (
				<LicenseSchemaPanel productId={currentProduct.id} />
			) : (
				<EmptyState
					title="No product selected"
					description="Pick a product from the top bar to view its license schema."
				/>
			)}
		</Page>
	);
}
