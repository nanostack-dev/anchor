import { getProductOptions } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { ProductEditForm } from "@/components/product/ProductEditForm";
import { productEditRoute } from "@/routes/products/$productId.edit";
import { productsRoute } from "@/routes/products/products";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

export default function ProductEditPage() {
	const { productId } = productEditRoute.useParams();
	const navigate = useNavigate();

	const productQuery = useSuspenseQuery(
		getProductOptions({
			path: { product_id: productId },
		}),
	);
	const product = productQuery.data;

	const handleBack = () => {
		navigate({ to: productsRoute.fullPath });
	};

	return (
		<Page
			title="Edit Product"
			description={`Update the name, description and configuration of ${product.name}.`}
			variant="narrow"
		>
			<ProductEditForm
				product={product}
				productId={productId}
				onSuccess={handleBack}
				onCancel={handleBack}
			/>
		</Page>
	);
}
