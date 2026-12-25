import { Page } from "@/components/common/Page";
import { ProductRoleDatatable } from "@/components/product/roles/ProductRoleDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { ButtonLink, EmptyState } from "@nanostackorg/design-system";
import { PlusIcon } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";

interface ProductRolesPageProps {
	resourceTypes?: string[];
}

export default function ProductRolesPage({
	resourceTypes = [],
}: ProductRolesPageProps) {
	const { currentProduct } = useProduct();
	const navigate = useNavigate();
	return (
		<Page
			title="Roles"
			description={
				currentProduct
					? `Role templates of ${currentProduct.name}. Every organization gets its own copy of each, and its members hold those copies.`
					: undefined
			}
			actions={
				currentProduct ? (
					<ButtonLink
						href={ROUTE_PATHS.PRODUCT_ROLE_NEW}
						variant="solid"
						tone="accent"
						leading={<PlusIcon />}
					>
						Create role
					</ButtonLink>
				) : undefined
			}
		>
			{currentProduct ? (
				<ProductRoleDatatable
					key={currentProduct.id}
					productId={currentProduct.id}
					resourceTypes={resourceTypes}
					onResourceTypesChange={(slugs) =>
						void navigate({
							to: ROUTE_PATHS.PRODUCT_ROLES,
							search: {
								resource_type: slugs.length ? slugs.join(",") : undefined,
							},
							replace: true,
						})
					}
				/>
			) : (
				<EmptyState
					title="Select a product"
					description="Please select a product to manage roles."
				/>
			)}
		</Page>
	);
}
