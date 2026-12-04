import type { ProductRoleResponse } from "@/client";
import { Page } from "@/components/common/Page";
import { useScopeTypes } from "@/components/product/resource-types/ResourceTypeSelect";
import { typeName } from "@/components/product/resource-types/resource-type-scope";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Badge,
	Button,
	ButtonLink,
	Card,
	DescriptionItem,
	DescriptionList,
	Inline,
	Text,
} from "@nanostackorg/design-system";
import { PencilSimpleIcon } from "@phosphor-icons/react";
import dayjs from "dayjs";
import { ProductRoleEditor } from "./ProductRoleEditor";

interface ProductRoleDetailViewProps {
	productId: string;
	role: ProductRoleResponse;
	editing: boolean;
	onCancel: () => void;
	onSaved: () => void;
}

export function ProductRoleDetailView({
	productId,
	role,
	editing,
	onCancel,
	onSaved,
}: ProductRoleDetailViewProps) {
	const scopeName = typeName(
		useScopeTypes(productId).data ?? [],
		role.resource_type,
	);
	return (
		<Page
			variant="default"
			breadcrumb={[
				{ label: "All roles", href: ROUTE_PATHS.PRODUCT_ROLES },
				{ label: role.name },
			]}
			title={editing ? `Edit ${role.name}` : role.name}
			description={role.description || "No description."}
			actions={
				editing ? (
					<Button onClick={onCancel}>Cancel editing</Button>
				) : (
					<ButtonLink
						href={`${ROUTE_PATHS.PRODUCT_ROLE_DETAIL.replace(
							"$roleId",
							encodeURIComponent(role.id),
						)}?${new URLSearchParams({ edit: "true" }).toString()}`}
						variant="solid"
						tone="accent"
						leading={<PencilSimpleIcon />}
					>
						Edit role
					</ButtonLink>
				)
			}
		>
			{editing ? (
				<ProductRoleEditor
					key={role.id}
					productId={productId}
					mode="edit"
					existingRole={role}
					onCancel={onCancel}
					onSaved={onSaved}
				/>
			) : (
				<section aria-label="Role details">
					<Card>
						<DescriptionList layout="inline">
							<DescriptionItem term="Name">
								<Text as="span" weight="medium">
									{role.name}
								</Text>
							</DescriptionItem>
							<DescriptionItem term="Resource type">
								{scopeName}
							</DescriptionItem>
							<DescriptionItem term="Description">
								{role.description || "No description"}
							</DescriptionItem>
							<DescriptionItem
								term={`Permissions (${role.permissions.length})`}
							>
								{role.permissions.length ? (
									<Inline gap={2} wrap>
										{role.permissions.map((permission) => (
											<Badge key={permission.permission_name} variant="outline">
												{permission.permission_name}
											</Badge>
										))}
									</Inline>
								) : (
									"No permissions assigned"
								)}
							</DescriptionItem>
							<DescriptionItem term="Created">
								{dayjs(role.created_at).format("D MMMM YYYY H:mm")}
							</DescriptionItem>
							<DescriptionItem term="Updated">
								{dayjs(role.updated_at).format("D MMMM YYYY H:mm")}
							</DescriptionItem>
						</DescriptionList>
					</Card>
				</section>
			)}
		</Page>
	);
}
