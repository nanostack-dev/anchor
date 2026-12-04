import { getLicenseSchemaOptions } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { LicenseTemplateDatatable } from "@/components/license/LicenseTemplateDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { ButtonLink, EmptyState } from "@nanostackorg/design-system";
import { PlusIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";

export default function LicenseTemplatesPage() {
	const { currentProduct } = useProduct();
	const schemaQuery = useQuery({
		...getLicenseSchemaOptions({
			path: { product_id: currentProduct?.id ?? "" },
		}),
		enabled: !!currentProduct,
		retry: false,
	});

	return (
		<Page
			title="License templates"
			description="Named, reusable sets of values satisfying this product's license schema: the tiers an organization can be instantiated onto."
			actions={
				currentProduct && schemaQuery.data ? (
					<ButtonLink
						href={ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATE_NEW}
						variant="solid"
						tone="accent"
						leading={<PlusIcon />}
					>
						Create template
					</ButtonLink>
				) : undefined
			}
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
