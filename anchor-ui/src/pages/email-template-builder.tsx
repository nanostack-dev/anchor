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
			<Page title="Email template" variant="full">
				<EmptyState title="Select a product to edit templates" />
			</Page>
		);
	}

	return (
		<EmailTemplateBuilder
			productId={currentProduct.id}
			templateId={templateId}
		/>
	);
}
