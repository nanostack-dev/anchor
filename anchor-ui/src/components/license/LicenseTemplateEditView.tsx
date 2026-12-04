import {
	type LicenseSchemaResponse,
	type LicenseTemplateResponse,
	LicenseTemplateStatus,
} from "@/client";
import { Page } from "@/components/common/Page";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	ButtonLink,
	Inline,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import {
	ArrowLeftIcon as ArrowLeft,
	PencilSimpleIcon as PenLine,
} from "@phosphor-icons/react";

import dayjs from "dayjs";
import { LicenseTemplateForm } from "./LicenseTemplateForm";
import { LicenseValueFields } from "./LicenseValueFields";

interface LicenseTemplateEditViewProps {
	productId: string;
	schema: LicenseSchemaResponse;
	template?: LicenseTemplateResponse;
	editing: boolean;
	onEdit: () => void;
	onCancel: () => void;
	onSaved: (template: LicenseTemplateResponse) => void;
}

export function LicenseTemplateBackLink() {
	return (
		<ButtonLink
			href={ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATES}
			variant="ghost"
			leading={<ArrowLeft />}
		>
			All templates
		</ButtonLink>
	);
}

export function LicenseTemplateEditView({
	productId,
	schema,
	template,
	editing,
	onEdit,
	onCancel,
	onSaved,
}: LicenseTemplateEditViewProps) {
	const archived = template?.status === LicenseTemplateStatus.ARCHIVED;
	const showForm = !template || (editing && !archived);
	const title = template
		? showForm
			? `Edit ${template.name}`
			: template.name
		: "Create template";
	return (
		<Page
			breadcrumb={[
				{ label: "Templates", href: ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATES },
				{ label: title },
			]}
			title={title}
			description={
				showForm
					? "A named set of values for this product’s organization licenses."
					: template?.description || "No description."
			}
			variant={showForm ? "narrow" : "default"}
			meta={
				template && !showForm ? (
					<Inline gap={3}>
						<StatusBadge tone={archived ? "neutral" : "success"}>
							{template.status}
						</StatusBadge>
						<Text as="span" size="sm" tone="muted">
							Created {dayjs(template.created_at).format("D MMMM YYYY H:mm")} ·
							Updated {dayjs(template.updated_at).format("D MMMM YYYY H:mm")}
						</Text>
					</Inline>
				) : undefined
			}
			actions={
				!showForm && !archived ? (
					<Button
						variant="solid"
						tone="accent"
						leading={<PenLine />}
						onClick={onEdit}
					>
						Edit template
					</Button>
				) : undefined
			}
		>
			<Stack gap={6}>
				{archived && (
					<Alert
						tone="neutral"
						title="This template is archived and can no longer be edited."
					/>
				)}
				<Stack as="section" gap={6} aria-label="Template details">
					{showForm ? (
						<LicenseTemplateForm
							productId={productId}
							schema={schema}
							template={template}
							onCancel={onCancel}
							onSaved={onSaved}
						/>
					) : (
						template && (
							<LicenseValueFields
								fields={schema.fields}
								values={template.values}
							/>
						)
					)}
				</Stack>
			</Stack>
		</Page>
	);
}
