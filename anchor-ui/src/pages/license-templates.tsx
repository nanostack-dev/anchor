import { Page } from "@/components/common/Page";
import { LicenseTemplateDatatable } from "@/components/license/LicenseTemplateDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState } from "@nanostackorg/design-system";

export default function LicenseTemplatesPage() {
	const { currentProduct } = useProduct();

	return (
		<Page
			title="License Templates"
			description="Named, reusable sets of values satisfying this product's license schema — the tiers an organization can be instantiated onto."
		>
			{currentProduct ? (
				<LicenseTemplateDatatable productId={currentProduct.id} />
			) : (
				<EmptyState
					title="No product selected"
					description="Pick a product from the top bar to view its license templates."
				/>
			)}
		</Page>
	);
}
