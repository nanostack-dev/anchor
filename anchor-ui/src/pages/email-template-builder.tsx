import { Page } from "@/components/common/Page";
import { EmailTemplateBuilder } from "@/components/email/EmailTemplateBuilder";
import { useProduct } from "@/context/product/ProductContext";
import { EmptyState } from "@nanostackorg/design-system";

interface EmailTemplateBuilderPageProps {
	templateId: string;
}

export default function EmailTemplateBuilderPage({
	templateId,
}: EmailTemplateBuilderPageProps) {
	const { currentProduct } = useProduct();

	if (!currentProduct) {
		return (
			<Page title="Email template">
				<EmptyState
					title="No product selected"
					description="Pick a product from the top bar to edit its email templates."
				/>
			</Page>
		);
	}

	return (
		<EmailTemplateBuilder
			key={templateId}
			productId={currentProduct.id}
			templateId={templateId}
		/>
	);
}
