import type { ProductRoleResponse } from "@/client";
import {
	createProductRoleMutation,
	getProductRoleQueryKey,
	updateProductRoleMutation,
} from "@/client/@tanstack/react-query.gen";
import { zProductRoleCreateRequest } from "@/client/zod.gen";
import {
	ResourceTypeSelect,
	useScopeTypes,
} from "@/components/product/resource-types/ResourceTypeSelect";
import {
	type ScopeType,
	scopeFilter,
	typeName,
	typesInScope,
	typesOutsideScope,
} from "@/components/product/resource-types/resource-type-scope";
import { getApiErrorMessage } from "@/lib/api-error";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Badge,
	Button,
	DescriptionItem,
	DescriptionList,
	Field,
	FormActions,
	FormSection,
	Inline,
	Input,
	Stack,
	Text,
	Textarea,
	useToast,
} from "@nanostackorg/design-system";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ScopedPermissionPicker } from "./ScopedPermissionPicker";
import { useScopedPermissions } from "./role-queries";

const detailsSchema = zProductRoleCreateRequest.pick({
	name: true,
	description: true,
});

interface RoleDraft {
	scope: string;
	name: string;
	description: string;
	permissions: string[];
}

export interface ProductRoleEditorProps {
	productId: string;
	mode: "create" | "edit";
	existingRole?: ProductRoleResponse;
	onSaved: (role: ProductRoleResponse) => void;
	onCancel: () => void;
}

function fieldErrors(draft: RoleDraft) {
	const result = detailsSchema.safeParse({
		name: draft.name.trim(),
		description: draft.description || undefined,
	});
	const errors: Partial<Record<"name" | "description", string>> = {};
	if (result.success) return errors;
	for (const issue of result.error.issues) {
		const field = issue.path[0];
		if (field === "name")
			errors.name =
				draft.name.trim().length < 2
					? "Give the role a name of at least 2 characters."
					: "Use at most 100 characters.";
		if (field === "description")
			errors.description = "Use at most 500 characters.";
	}
	return errors;
}

function TypesError({ retry }: { retry: () => void }) {
	return (
		<Alert
			tone="critical"
			title="Couldn't load the resource types"
			action={
				<Button size="sm" onClick={retry}>
					Try again
				</Button>
			}
		>
			Anchor didn't answer. Check your connection and try again.
		</Alert>
	);
}

function BadgeLabel({ children }: { children: string }) {
	return (
		<span className="block max-w-[14rem] truncate" title={children}>
			{children}
		</span>
	);
}

function ScopeSummary({ types, scope }: { types: ScopeType[]; scope: string }) {
	const inScope = typesInScope(types, scope);
	const outside = typesOutsideScope(types, scope);
	return (
		<div className="rounded-lg bg-subtle p-4">
			<Stack gap={3}>
				<Text weight="medium">
					It can hold permissions of{" "}
					{inScope.length === 1 ? "this type" : `these ${inScope.length} types`}
				</Text>
				<Inline gap={2}>
					{inScope.map((type) => (
						<Badge
							key={type.slug}
							tone={type.slug === scope ? "accent" : "neutral"}
						>
							<BadgeLabel>{type.name}</BadgeLabel>
						</Badge>
					))}
				</Inline>
				{outside.length > 0 && (
					<Text tone="muted" size="xs">
						Not offered: {outside.map((type) => type.name).join(", ")}. A role
						holds only permissions of its own type and the types below it.
					</Text>
				)}
			</Stack>
		</div>
	);
}

export function ProductRoleEditor({
	productId,
	mode,
	existingRole,
	onSaved,
	onCancel,
}: ProductRoleEditorProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const editing = mode === "edit";
	const [touched, setTouched] = useState(false);
	const [draft, setDraft] = useState<RoleDraft>(() => ({
		scope: existingRole?.resource_type ?? "",
		name: existingRole?.name ?? "",
		description: existingRole?.description ?? "",
		permissions:
			existingRole?.permissions.map((grant) => grant.permission_name) ?? [],
	}));
	const typesQuery = useScopeTypes(productId);
	const types = typesQuery.data ?? [];
	const scopeKnown = types.some((type) => type.slug === draft.scope);
	const permissionsQuery = useScopedPermissions(
		productId,
		scopeKnown ? scopeFilter(types, draft.scope) : undefined,
		scopeKnown,
	);
	const errors = fieldErrors(draft);
	const scopeName = typeName(types, draft.scope);

	const finish = (role: ProductRoleResponse, verb: string) => {
		void queryClient.invalidateQueries({
			predicate: (cached) => {
				const [key] = cached.queryKey as [{ _id?: string }];
				return key?._id === "searchProductRoles";
			},
		});
		void queryClient.invalidateQueries({
			queryKey: getProductRoleQueryKey({
				path: { product_id: productId, role_id: role.id },
			}),
		});
		toast.show({
			tone: "success",
			title: `Role ${verb}`,
			description: role.name,
		});
		onSaved(role);
	};
	const create = useMutation({
		...createProductRoleMutation(),
		onSuccess: (role) => finish(role, "created"),
	});
	const update = useMutation({
		...updateProductRoleMutation(),
		onSuccess: (role) => finish(role, "updated"),
	});
	const saving = create.isPending || update.isPending;
	const saveError = create.error ?? update.error;

	const offeredNames = new Set(
		(permissionsQuery.data ?? []).map((permission) => permission.name),
	);
	const keptPermissions = draft.permissions.filter((name) =>
		offeredNames.has(name),
	);

	const save = () => {
		const description = draft.description.trim() || undefined;
		if (editing && existingRole)
			update.mutate({
				path: { product_id: productId, role_id: existingRole.id },
				body: {
					name: draft.name.trim(),
					description: description ?? null,
					permissions: keptPermissions,
				},
			});
		else
			create.mutate({
				path: { product_id: productId },
				body: {
					name: draft.name.trim(),
					description,
					resource_type: draft.scope,
					permissions: keptPermissions,
				},
			});
	};

	const change = (patch: Partial<RoleDraft>) =>
		setDraft((value) => ({ ...value, ...patch }));

	const permissionState = permissionsQuery.isError
		? {
				status: "error" as const,
				retry: () => {
					void permissionsQuery.refetch();
				},
			}
		: permissionsQuery.data
			? { status: "ready" as const, permissions: permissionsQuery.data }
			: { status: "loading" as const };

	// Saving before the offered permissions load would send an empty list and
	// drop every grant the role holds.
	const ready = scopeKnown && permissionState.status === "ready";

	return (
		<form
			noValidate
			onKeyDown={(event) => {
				// Enter picks an option or narrows a search; only the button saves.
				const target = event.target as HTMLElement;
				if (
					event.key === "Enter" &&
					(target.getAttribute("role") === "combobox" ||
						target.getAttribute("type") === "search" ||
						target.closest("[data-permission-search]"))
				)
					event.preventDefault();
			}}
			onSubmit={(event) => {
				event.preventDefault();
				setTouched(true);
				if (ready && Object.keys(errors).length === 0) save();
			}}
		>
			<Stack gap={6}>
				{!editing && (
					<FormSection
						title="Scope"
						description="Choose the resource type members hold this role on. It decides which permissions the role can hold, and it never changes after you create the role."
					>
						<Field
							label="Resource type"
							description={
								draft.scope
									? undefined
									: "Choose a resource type to see the permissions the role can hold."
							}
						>
							<ResourceTypeSelect
								id="role-scope"
								productId={productId}
								value={draft.scope}
								onChange={(scope) => change({ scope })}
							/>
						</Field>
						{scopeKnown && <ScopeSummary types={types} scope={draft.scope} />}
					</FormSection>
				)}

				<FormSection
					title="Details"
					description={
						editing
							? "Rename the role or change its description."
							: scopeKnown
								? `Name the ${scopeName} role.`
								: "Name the role."
					}
				>
					<Field label="Name" error={touched ? errors.name : undefined}>
						<Input
							value={draft.name}
							maxLength={120}
							placeholder="e.g. Project admin"
							onValueChange={(name) => change({ name })}
							onBlur={() => setTouched(true)}
						/>
					</Field>
					<Field label="Description" optional error={errors.description}>
						<Textarea
							value={draft.description}
							rows={3}
							onValueChange={(description) => change({ description })}
						/>
					</Field>
					{editing && (
						<Field
							label="Resource type"
							description="A role's resource type never changes."
						>
							<Input value={scopeName} readOnly />
						</Field>
					)}
				</FormSection>

				<FormSection
					title="Permissions"
					description={
						scopeKnown
							? `Grouped by resource type, from ${scopeName} down.`
							: "The permissions a role can hold depend on its resource type."
					}
				>
					{scopeKnown ? (
						<ScopedPermissionPicker
							types={types}
							scope={draft.scope}
							state={permissionState}
							selected={draft.permissions}
							onChange={(permissions) => change({ permissions })}
							newPermissionHref={`${ROUTE_PATHS.PRODUCT_RESOURCE_PERMISSION_NEW}?resource_type=${encodeURIComponent(draft.scope)}`}
						/>
					) : editing && typesQuery.isError ? (
						<TypesError retry={() => void typesQuery.refetch()} />
					) : (
						<Text tone="muted">
							{editing || typesQuery.isPending
								? "Loading the resource types…"
								: "Choose a resource type first."}
						</Text>
					)}
				</FormSection>

				{ready && (
					<FormSection
						title="Summary"
						description={
							editing
								? "Check the changes, then save."
								: "Check the role, then create it."
						}
					>
						<RoleReview
							draft={draft}
							types={types}
							permissions={permissionsQuery.data ?? []}
							kept={keptPermissions}
							original={
								existingRole?.permissions.map(
									(grant) => grant.permission_name,
								) ?? []
							}
							editing={editing}
						/>
					</FormSection>
				)}

				{saveError && (
					<Alert
						tone="critical"
						title={`Anchor didn't ${editing ? "save" : "create"} the role`}
						live="assertive"
					>
						{getApiErrorMessage(saveError) ?? "Try again in a moment."}
					</Alert>
				)}

				<FormActions>
					<Button type="button" onClick={onCancel}>
						Cancel
					</Button>
					<Button
						type="submit"
						variant="solid"
						tone="accent"
						loading={saving}
						disabled={!ready}
					>
						{editing ? "Save changes" : "Create role"}
					</Button>
				</FormActions>
			</Stack>
		</form>
	);
}

function RoleReview({
	draft,
	types,
	permissions,
	kept,
	original,
	editing,
}: {
	draft: RoleDraft;
	types: ScopeType[];
	permissions: { name: string; resource_type: string }[];
	kept: string[];
	original: string[];
	editing: boolean;
}) {
	const scopeOf = new Map(
		permissions.map((permission) => [
			permission.name,
			permission.resource_type,
		]),
	);
	const removed = editing
		? original.filter((name) => !kept.includes(name))
		: [];
	const groups = typesInScope(types, draft.scope)
		.map((type) => ({
			type,
			names: kept.filter((name) => scopeOf.get(name) === type.slug),
		}))
		.filter((group) => group.names.length > 0);
	return (
		<DescriptionList layout="inline">
			<DescriptionItem term="Resource type">
				{typeName(types, draft.scope)}
			</DescriptionItem>
			<DescriptionItem term="Name">
				<Text as="span" weight="medium">
					{draft.name.trim()}
				</Text>
			</DescriptionItem>
			<DescriptionItem term="Description">
				<span className="whitespace-pre-wrap">
					{draft.description.trim() || "No description"}
				</span>
			</DescriptionItem>
			<DescriptionItem term="Permissions">
				{groups.length === 0 ? (
					"None. Members holding this role get no permission from it."
				) : (
					<Stack gap={3}>
						{groups.map((group) => (
							<Stack key={group.type.slug} gap={2}>
								<Text size="xs" tone="muted">
									{group.type.name}
								</Text>
								<Inline gap={2}>
									{group.names.map((name) => (
										<Badge key={name} variant="outline">
											<BadgeLabel>
												{`${name}${editing && !original.includes(name) ? " · new" : ""}`}
											</BadgeLabel>
										</Badge>
									))}
								</Inline>
							</Stack>
						))}
					</Stack>
				)}
			</DescriptionItem>
			{removed.length > 0 && (
				<DescriptionItem term="Removed">
					<Inline gap={2}>
						{removed.map((name) => (
							<Badge key={name} tone="critical" variant="outline">
								<BadgeLabel>{name}</BadgeLabel>
							</Badge>
						))}
					</Inline>
				</DescriptionItem>
			)}
		</DescriptionList>
	);
}
