import { Page } from "@/components/common/Page";
import { ProductResourcePermissionDatatable } from "@/components/product/permissions/ProductResourcePermissionDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { ButtonLink, EmptyState } from "@nanostackorg/design-system";
import { PlusIcon } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";

interface ProductResourcePermissionsPageProps {
	resourceTypes?: string[];
}

export default function ProductResourcePermissionsPage({
	resourceTypes = [],
}: ProductResourcePermissionsPageProps) {
	const { currentProduct } = useProduct();
	const navigate = useNavigate();

	if (!currentProduct) {
		return (
			<Page title="Resource permissions">
				<EmptyState
					title="Select a product"
					description="Please select a product to manage resource permissions."
				/>
			</Page>
		);
	}

	const createHref =
		resourceTypes.length === 1
			? `${ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_NEW}?resource_type=${encodeURIComponent(resourceTypes[0])}`
			: ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_NEW;

	return (
		<Page
			title="Resource permissions"
			description={`Manage resource permissions for ${currentProduct.name}. Each one is scoped to a resource type.`}
			actions={
				<ButtonLink
					href={createHref}
					variant="solid"
					tone="accent"
					leading={<PlusIcon />}
				>
					Create permission
				</ButtonLink>
			}
			pageInfo={{
				title: "Resource permissions",
				description:
					"Custom permissions you define for your product, such as file:read or user:write. An Anchor admin sets them, and each one names an action in your product's domain.",
				linkTo: ROUTE_PATHS.PRODUCT_PERMISSIONS,
				linkText: "See the permissions Anchor defines",
			}}
		>
			<ProductResourcePermissionDatatable
				key={currentProduct.id}
				productId={currentProduct.id}
				resourceTypes={resourceTypes}
				onResourceTypesChange={(slugs) =>
					void navigate({
						to: ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS,
						search: {
							resource_type: slugs.length ? slugs.join(",") : undefined,
						},
						replace: true,
					})
				}
			/>
		</Page>
	);
}
