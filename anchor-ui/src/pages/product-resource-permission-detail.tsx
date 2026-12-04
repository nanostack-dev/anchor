import { getProductResourcePermissionOptions } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { ProductResourcePermissionDetailView } from "@/components/product/permissions/ProductResourcePermissionDetailView";
import { useProduct } from "@/hooks/useProduct";
import { apiErrorHasCode, getApiErrorMessage } from "@/lib/api-error";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { Alert, Button, Skeleton, Stack } from "@nanostackorg/design-system";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

interface ProductResourcePermissionDetailPageProps {
	permissionName: string;
	editing: boolean;
}

export default function ProductResourcePermissionDetailPage({
	permissionName,
	editing,
}: ProductResourcePermissionDetailPageProps) {
	const { currentProduct } = useProduct();
	const productId = currentProduct?.id ?? "";
	const navigate = useNavigate();
	const permissionQuery = useQuery({
		retry: (failureCount, error) =>
			failureCount < 3 &&
			!apiErrorHasCode(error, "RESOURCE_PERMISSION_NOT_FOUND"),
		...getProductResourcePermissionOptions({
			path: { product_id: productId, permission_name: permissionName },
		}),
		enabled: !!productId,
	});
	const viewPermission = () =>
		void navigate({
			to: ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_DETAIL,
			params: { permissionName },
			search: {},
			replace: true,
		});

	if (
		!currentProduct ||
		permissionQuery.isPending ||
		permissionQuery.isError ||
		!permissionQuery.data
	) {
		return (
			<Page
				variant="default"
				breadcrumb={[
					{
						label: "All resource permissions",
						href: ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS,
					},
				]}
				title={
					!currentProduct
						? "Select a product"
						: permissionQuery.isPending
							? "Loading resource permission"
							: "Could not load resource permission"
				}
			>
				{permissionQuery.isPending && currentProduct && (
					<Stack gap={3} aria-busy="true">
						<Skeleton shape="text" width="1/2" />
						<Skeleton shape="rect" height="lg" />
					</Stack>
				)}
				{permissionQuery.isError && (
					<Alert
						tone="critical"
						title="The permission did not load"
						action={
							<Button size="sm" onClick={() => void permissionQuery.refetch()}>
								Try again
							</Button>
						}
					>
						{getApiErrorMessage(permissionQuery.error) ??
							"Try again in a moment."}
					</Alert>
				)}
			</Page>
		);
	}

	return (
		<ProductResourcePermissionDetailView
			key={`${permissionName}:${editing}`}
			productId={productId}
			permission={permissionQuery.data}
			editing={editing}
			onCancel={viewPermission}
			onSaved={() => {
				void permissionQuery.refetch();
				viewPermission();
			}}
		/>
	);
}
