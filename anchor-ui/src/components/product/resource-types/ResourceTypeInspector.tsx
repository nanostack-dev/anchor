import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Button,
	ButtonLink,
	Card,
	Checkbox,
	DescriptionItem,
	DescriptionList,
	Divider,
	Field,
	FieldGroup,
	Inline,
	Input,
	Skeleton,
	Stack,
	Switch,
	Text,
} from "@nanostackorg/design-system";
import { LockIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";

import {
	type TreeType,
	childrenOf,
	parentCandidates,
	plural,
	slugProblem,
} from "./resource-type-tree";

export type TypeUsage =
	| { state: "unpublished" }
	| { state: "loading" }
	| { state: "error"; retry: () => void }
	| { state: "ready"; roles: number; permissions: number };

export interface ResourceTypeInspectorProps {
	type: TreeType | null;
	types: TreeType[];
	editing: boolean;
	naming?: boolean;
	reservedSlugs?: ReadonlySet<string>;
	usage: TypeUsage;
	deleteBlockers: string[];
	addBlocker?: string;
	onRename: (name: string) => void;
	onSlugChange: (slug: string) => void;
	onToggleParent: (parentKey: string) => void;
	onNestsChange: (nests: boolean) => void;
	onCustomRolesChange: (on: boolean) => void;
	onAddChild: () => void;
	onDelete: () => void;
}

function Section({ children }: { children: React.ReactNode }) {
	return (
		<Stack gap={4}>
			<Divider />
			{children}
		</Stack>
	);
}

function UsageCounts({ usage }: { usage: TypeUsage }) {
	if (usage.state === "loading")
		return (
			<div aria-busy="true" aria-label="Loading usage">
				<Skeleton width="3/4" />
			</div>
		);
	if (usage.state === "error")
		return (
			<Stack gap={2} align="start">
				<Text tone="critical">Couldn't count the roles and permissions.</Text>
				<Button size="sm" onClick={usage.retry}>
					Try again
				</Button>
			</Stack>
		);
	if (usage.state === "unpublished")
		return (
			<Text tone="muted">
				0 roles · 0 permissions. Roles and permissions can use it once it is
				published.
			</Text>
		);
	return (
		<Text>
			{plural(usage.roles, "role", "roles")} ·{" "}
			{plural(usage.permissions, "permission", "permissions")}
		</Text>
	);
}

export function ResourceTypeInspector({
	type,
	types,
	editing,
	naming = false,
	reservedSlugs,
	usage,
	deleteBlockers,
	addBlocker,
	onRename,
	onSlugChange,
	onToggleParent,
	onNestsChange,
	onCustomRolesChange,
	onAddChild,
	onDelete,
}: ResourceTypeInspectorProps) {
	if (!type)
		return (
			<aside aria-label="Resource type details" className="min-w-0">
				<Card
					headingLevel={2}
					padding="sm"
					title="No type selected"
					description="Select a type in the tree to see where it sits and what uses it."
				/>
			</aside>
		);

	if (naming && !type.name.trim())
		return (
			<aside aria-label="Resource type details" className="min-w-0">
				<Card
					headingLevel={2}
					padding="sm"
					title="New type"
					description="Name it in the tree. Enter keeps it, Escape drops it."
				/>
			</aside>
		);

	const byKey = new Map(types.map((item) => [item.key, item]));
	const candidates = parentCandidates(types, type.key);
	const children = childrenOf(types, type.key);
	const filtered = (path: string) =>
		`${path}?${new URLSearchParams({ resource_type: type.slug }).toString()}`;
	const switchLocked = !type.published;
	const slugError =
		editing && !type.builtIn && !naming
			? slugProblem(types, type, reservedSlugs)
			: "";
	const nameMissing = !naming && !type.name.trim();
	const canEdit = editing && !type.builtIn;
	const parentNames = type.parents
		.map((key) => byKey.get(key)?.name ?? key)
		.join(", ");

	return (
		<aside aria-label="Resource type details" className="min-w-0">
			<Card
				headingLevel={2}
				padding="sm"
				title={
					<span className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
						{type.builtIn && (
							<LockIcon aria-hidden className="size-4 shrink-0 text-fg-muted" />
						)}
						{type.name || "New type"}
					</span>
				}
				description={
					type.builtIn
						? "Built in. Organization is the root of every tree: it can't be renamed, moved or deleted."
						: undefined
				}
			>
				<Stack gap={4}>
					{canEdit ? (
						<Stack gap={4}>
							<Field
								label="Name"
								error={nameMissing ? "Give the type a name." : undefined}
							>
								<Input
									value={type.name}
									maxLength={120}
									onValueChange={onRename}
								/>
							</Field>
							{type.published ? (
								<Field
									label="Slug"
									description="A published slug never changes."
								>
									<Input value={type.slug} mono readOnly />
								</Field>
							) : (
								<Field
									label="Slug"
									description={
										slugError
											? undefined
											: "API calls use this. It can't change after you publish."
									}
									error={slugError || undefined}
								>
									<Input
										value={type.slug}
										mono
										maxLength={49}
										onValueChange={onSlugChange}
									/>
								</Field>
							)}
						</Stack>
					) : (
						<DescriptionList>
							<DescriptionItem term="Slug">
								<Text as="span" mono>
									{type.slug}
								</Text>
							</DescriptionItem>
							{!type.builtIn && (
								<>
									<DescriptionItem term="Parents">
										{parentNames}
									</DescriptionItem>
									<DescriptionItem term="Nesting">
										{type.nestsInItself ? "Nests in itself" : "Doesn't nest"}
									</DescriptionItem>
								</>
							)}
							<DescriptionItem term="Below">
								{plural(children.length, "type", "types")}
							</DescriptionItem>
						</DescriptionList>
					)}

					{canEdit && (
						<Section>
							<FieldGroup
								legend="Allowed parent types"
								description={`An instance of ${type.name || "this type"} can sit under any of these.`}
							>
								<Stack gap={3} as="ul">
									{candidates.map((candidate) => {
										const checked = type.parents.includes(candidate.key);
										const last = checked && type.parents.length === 1;
										return (
											<li key={candidate.key} className="min-w-0">
												<Checkbox
													label={candidate.name || "New type"}
													checked={checked}
													disabled={last}
													onCheckedChange={() => onToggleParent(candidate.key)}
												/>
											</li>
										);
									})}
								</Stack>
							</FieldGroup>
						</Section>
					)}

					{canEdit && (
						<Section>
							<Checkbox
								label="Nests in itself"
								description="An instance can sit under another of the same type, like a folder inside a folder."
								checked={type.nestsInItself}
								onCheckedChange={onNestsChange}
							/>
						</Section>
					)}

					<Section>
						<Stack gap={3}>
							<Stack gap={2}>
								<Text weight="medium">Scoped to this type</Text>
								<UsageCounts usage={usage} />
							</Stack>
							{usage.state !== "unpublished" && !editing && (
								<Inline gap={3}>
									<ButtonLink
										href={filtered(ROUTE_PATHS.PRODUCT_ROLES)}
										size="sm"
									>
										View roles
									</ButtonLink>
									<ButtonLink
										href={filtered(ROUTE_PATHS.PRODUCT_RESOURCES_PERMISSIONS)}
										size="sm"
									>
										View permissions
									</ButtonLink>
								</Inline>
							)}
						</Stack>
					</Section>

					<Section key={`custom-roles-${type.key}`}>
						{editing ? (
							<Switch
								label="Custom roles"
								description={
									switchLocked
										? "Publish this type first, then turn on its custom roles."
										: `Organizations can create their own roles scoped to ${type.name || "this type"}, beside the roles your product manages.`
								}
								checked={type.customRoles}
								disabled={switchLocked}
								onCheckedChange={onCustomRolesChange}
							/>
						) : (
							<Stack gap={2}>
								<Text weight="medium">
									Custom roles {type.customRoles ? "on" : "off"}
								</Text>
								<Text tone="muted">
									{type.customRoles
										? `Organizations can create their own roles scoped to ${type.name}, beside the roles your product manages.`
										: "Organizations use only the roles your product manages."}
								</Text>
							</Stack>
						)}
					</Section>

					{editing && (
						<Section>
							<Stack gap={3} align="start">
								<Button
									size="sm"
									leading={<PlusIcon />}
									disabled={Boolean(addBlocker)}
									onClick={onAddChild}
								>
									Add child type
								</Button>
								{addBlocker && <Text tone="muted">{addBlocker}</Text>}
								{!type.builtIn && (
									<>
										<Button
											tone="critical"
											size="sm"
											leading={<TrashIcon />}
											disabled={deleteBlockers.length > 0}
											onClick={onDelete}
										>
											Delete {type.name || "this type"}
										</Button>
										{deleteBlockers.length > 0 && (
											<Stack
												as="ul"
												gap={2}
												aria-label="Why it can't be deleted"
											>
												{deleteBlockers.map((reason) => (
													<li key={reason}>
														<Text as="span" tone="muted">
															{reason}
														</Text>
													</li>
												))}
											</Stack>
										)}
									</>
								)}
							</Stack>
						</Section>
					)}
				</Stack>
			</Card>
		</aside>
	);
}
