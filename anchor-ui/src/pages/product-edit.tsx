import { getProduct } from "@/client";
import { getProductOptions } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { ProductEditForm } from "@/components/product/ProductEditForm";
import { ProductNotFound } from "@/components/product/ProductNotFound";
import { useProduct } from "@/context/product/ProductContext";
import {
	describeQueryError,
	isHttpQueryError,
	unwrapQuery,
} from "@/lib/http-query-error";
import { productEditRoute } from "@/routes/products/$productId.edit";
import { productsRoute } from "@/routes/products/products";
import { Alert, Button, Skeleton, Stack } from "@nanostackorg/design-system";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

/** The API answers 404 to an unknown ID and 400 to an address that is no ID at all. */
const isMissing = (error: unknown) =>
	isHttpQueryError(error) && [400, 404].includes(error.status);

export default function ProductEditPage() {
	const { productId } = productEditRoute.useParams();
	const navigate = useNavigate();
	const { refreshProducts } = useProduct();

	const path = { product_id: productId };
	const {
		data: product,
		error,
		refetch,
	} = useQuery({
		...getProductOptions({ path }),
		queryFn: ({ signal }) => unwrapQuery(getProduct({ path, signal })),
		retry: (failures, error) => !isMissing(error) && failures < 3,
	});

	const handleBack = () => {
		navigate({ to: productsRoute.fullPath });
	};

	return (
		<Page
			title="General"
			description={
				product
					? `The name, description and configuration of ${product.name}.`
					: "The name, description and configuration of a product."
			}
			narrow
		>
			{product ? (
				<ProductEditForm
					product={product}
					productId={productId}
					onSuccess={() => {
						void refreshProducts();
						handleBack();
					}}
					onCancel={handleBack}
				/>
			) : isMissing(error) ? (
				<ProductNotFound />
			) : error ? (
				<Alert
					tone="critical"
					title="The product did not load"
					action={
						<Button size="sm" onClick={() => void refetch()}>
							Try again
						</Button>
					}
				>
					{describeQueryError(error)}
				</Alert>
			) : (
				<Stack gap={4} aria-busy="true">
					<Skeleton height="lg" />
					<Skeleton height="lg" />
					<Skeleton height="lg" />
				</Stack>
			)}
		</Page>
	);
}
