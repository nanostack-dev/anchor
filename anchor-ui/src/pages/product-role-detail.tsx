import { getProductRoleOptions } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { ProductRoleDetailView } from "@/components/product/roles/ProductRoleDetailView";
import { useProduct } from "@/hooks/useProduct";
import { apiErrorHasCode, getApiErrorMessage } from "@/lib/api-error";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { Alert, Button, Skeleton, Stack } from "@nanostackorg/design-system";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

interface ProductRoleDetailPageProps {
	roleId: string;
	editing: boolean;
}

export default function ProductRoleDetailPage({
	roleId,
	editing,
}: ProductRoleDetailPageProps) {
	const { currentProduct } = useProduct();
	const productId = currentProduct?.id ?? "";
	const navigate = useNavigate();
	const roleQuery = useQuery({
		retry: (failureCount, error) =>
			failureCount < 3 && !apiErrorHasCode(error, "ROLE_NOT_FOUND"),
		...getProductRoleOptions({
			path: { product_id: productId, role_id: roleId },
		}),
		enabled: !!productId,
	});
	const viewRole = () =>
		void navigate({
			to: ROUTE_PATHS.PRODUCT_ROLE_DETAIL,
			params: { roleId },
			search: {},
			replace: true,
		});

	if (
		!currentProduct ||
		roleQuery.isPending ||
		roleQuery.isError ||
		!roleQuery.data
	) {
		return (
			<Page
				variant="default"
				breadcrumb={[{ label: "All roles", href: ROUTE_PATHS.PRODUCT_ROLES }]}
				title={
					!currentProduct
						? "Select a product"
						: roleQuery.isPending
							? "Loading role"
							: "Could not load role"
				}
			>
				{roleQuery.isPending && currentProduct && (
					<Stack gap={3} aria-busy="true">
						<Skeleton shape="text" width="1/2" />
						<Skeleton shape="rect" height="lg" />
					</Stack>
				)}
				{roleQuery.isError && (
					<Alert
						tone="critical"
						title="The role did not load"
						action={
							<Button size="sm" onClick={() => void roleQuery.refetch()}>
								Try again
							</Button>
						}
					>
						{getApiErrorMessage(roleQuery.error) ?? "Try again in a moment."}
					</Alert>
				)}
			</Page>
		);
	}

	return (
		<ProductRoleDetailView
			productId={productId}
			role={roleQuery.data}
			editing={editing}
			onCancel={viewRole}
			onSaved={() => {
				void roleQuery.refetch();
				viewRole();
			}}
		/>
	);
}
