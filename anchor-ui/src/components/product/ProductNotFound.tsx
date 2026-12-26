import { ROUTE_PATHS } from "@/routes/routePaths";
import { ButtonLink, EmptyState } from "@nanostackorg/design-system";

/** A page whose address names a product that is not there. */
export function ProductNotFound() {
	return (
		<EmptyState
			headingLevel={2}
			title="Product not found"
			description="The product does not exist or you no longer have access to it."
			actions={
				<ButtonLink href={ROUTE_PATHS.PRODUCTS}>All products</ButtonLink>
			}
		/>
	);
}
