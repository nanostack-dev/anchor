import { createEmailTemplateMutation } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { EmailTemplatesDatatable } from "@/components/email/EmailTemplatesDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { getApiErrorMessage } from "@/lib/api-error";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { Alert, Button } from "@nanostackorg/design-system";
import { PlusIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

function uniqueSlug() {
	return `template-${Date.now().toString(36)}`;
}

export default function EmailTemplatesPage() {
	const { currentProduct } = useProduct();
	const queryClient = useQueryClient();
	const navigate = useNavigate();

	const createTemplate = useMutation({
		...createEmailTemplateMutation(),
		onSuccess: (template) => {
			void queryClient.invalidateQueries({
				predicate: (query) => {
					const key = query.queryKey[0] as
						| { _id?: string; path?: { product_id?: string } }
						| undefined;
					return (
						key?._id === "searchEmailTemplates" &&
						key.path?.product_id === template.product_id
					);
				},
			});
			navigate({
				to: ROUTE_PATHS.EMAIL_TEMPLATE_BUILDER,
				params: { templateId: template.id },
			});
		},
	});

	function handleCreate() {
		if (!currentProduct) return;
		createTemplate.mutate({
			path: { product_id: currentProduct.id },
			body: {
				slug: uniqueSlug(),
				name: "New template",
				subject: "Your subject here",
				body_html: "<p>Hello,</p><p>Edit this template to get started.</p>",
			},
		});
	}

	const createButton = currentProduct ? (
		<Button
			variant="solid"
			tone="accent"
			leading={<PlusIcon />}
			onClick={handleCreate}
			loading={createTemplate.isPending}
		>
			Create template
		</Button>
	) : undefined;

	return (
		<Page
			title="Email templates"
			description="Transactional emails this product sends, with their variables and test data."
			variant="full"
			actions={createButton}
		>
			{createTemplate.isError ? (
				<Alert
					tone="critical"
					live="assertive"
					title="The template was not created"
				>
					{getApiErrorMessage(createTemplate.error) ??
						"The request did not finish. Try again."}
				</Alert>
			) : null}
			<EmailTemplatesDatatable />
		</Page>
	);
}
