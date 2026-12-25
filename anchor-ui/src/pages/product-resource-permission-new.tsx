import { Page } from "@/components/common/Page";
import { CreateProductResourcePermissionForm } from "@/components/product/permissions/CreateProductResourcePermissionForm";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { EmptyState } from "@nanostackorg/design-system";
import { useNavigate } from "@tanstack/react-router";

interface ProductResourcePermissionNewPageProps {
	resourceType?: string;
}

export default function ProductResourcePermissionNewPage({
	resourceType,
}: ProductResourcePermissionNewPageProps) {
	const { currentProduct } = useProduct();
	const navigate = useNavigate();
	return (
		<Page
			narrow
			breadcrumb={[
				{
					label: "Resource permissions",
					href: ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS,
				},
				{ label: "Create permission" },
			]}
			title="Create permission"
			description="Choose the resource type it applies to first, then name it."
		>
			{currentProduct ? (
				<CreateProductResourcePermissionForm
					key={currentProduct.id}
					productId={currentProduct.id}
					initialResourceType={resourceType}
					onCancel={() =>
						void navigate({ to: ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS })
					}
					onCreated={(permission) =>
						void navigate({
							to: ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_DETAIL,
							params: { permissionName: permission.name },
							search: {},
						})
					}
				/>
			) : (
				<EmptyState
					title="Select a product"
					description="Please select a product to create a permission."
				/>
			)}
		</Page>
	);
}
