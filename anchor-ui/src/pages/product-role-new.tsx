import { Page } from "@/components/common/Page";
import { ProductRoleEditor } from "@/components/product/roles/ProductRoleEditor";
import { useProduct } from "@/hooks/useProduct";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { EmptyState } from "@nanostackorg/design-system";
import { useNavigate } from "@tanstack/react-router";

export default function ProductRoleNewPage() {
	const { currentProduct } = useProduct();
	const navigate = useNavigate();
	return (
		<Page
			variant="default"
			breadcrumb={[
				{ label: "All roles", href: ROUTE_PATHS.PRODUCT_ROLES },
				{ label: "New role" },
			]}
			title="New role"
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
