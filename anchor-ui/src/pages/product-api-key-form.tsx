import { Page } from "@/components/common/Page";
import { ProductApiKeyForm } from "@/components/product/apikey/ProductApiKeyForm";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState } from "@nanostackorg/design-system";
import { KeyIcon } from "@phosphor-icons/react";

interface ProductApiKeyFormPageProps {
	mode: "create" | "edit";
	apiKeyId?: string;
}

export default function ProductApiKeyFormPage({
	mode,
	apiKeyId,
}: ProductApiKeyFormPageProps) {
	const { currentProduct } = useProduct();

	if (!currentProduct) {
		return (
			<Page>
				<EmptyState
					icon={<KeyIcon />}
					title="No product selected"
					description="Select a product in the top bar to manage its API keys."
				/>
			</Page>
		);
	}

	return (
		<ProductApiKeyForm
			key={apiKeyId}
			productId={currentProduct.id}
			productName={currentProduct.name}
			mode={mode}
			apiKeyId={apiKeyId}
		/>
	);
}
