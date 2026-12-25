import { Page } from "@/components/common/Page";
import { ProductRoleEditor } from "@/components/product/roles/ProductRoleEditor";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { EmptyState } from "@nanostackorg/design-system";
import { useNavigate } from "@tanstack/react-router";

export default function ProductRoleNewPage() {
	const { currentProduct } = useProduct();
	const navigate = useNavigate();
	return (
		<Page
			narrow
			breadcrumb={[
				{ label: "Roles", href: ROUTE_PATHS.PRODUCT_ROLES },
				{ label: "Create role" },
			]}
			title="Create role"
			description="A role your product manages: every organization's members can hold it."
		>
			{currentProduct ? (
				<ProductRoleEditor
					key={currentProduct.id}
					productId={currentProduct.id}
					mode="create"
					onCancel={() => void navigate({ to: ROUTE_PATHS.PRODUCT_ROLES })}
					onSaved={(role) =>
						void navigate({
							to: ROUTE_PATHS.PRODUCT_ROLE_DETAIL,
							params: { roleId: role.id },
							search: {},
						})
					}
				/>
			) : (
				<EmptyState
					title="Select a product"
					description="Please select a product to create a role."
				/>
			)}
		</Page>
	);
}
