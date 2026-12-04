import type { ProductResourcePermissionResponse } from "@/client";
import {
	type ScopeType,
	typeName,
	typesInScope,
	typesOutsideScope,
} from "@/components/product/resource-types/resource-type-scope";
import {
	Alert,
	Badge,
	Button,
	ButtonLink,
	Checkbox,
	EmptyState,
	Field,
	Inline,
	Input,
	Skeleton,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useId, useMemo, useState } from "react";

export type PermissionListState =
	| { status: "loading" }
	| { status: "error"; retry: () => void }
	| { status: "ready"; permissions: ProductResourcePermissionResponse[] };

export interface ScopedPermissionPickerProps {
	types: ScopeType[];
	scope: string;
	state: PermissionListState;
	selected: string[];
	onChange: (selected: string[]) => void;
	newPermissionHref?: string;
}

function listNames(names: string[], limit = 5) {
	if (names.length <= limit) return names.join(", ");
	return `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;
}

export function ScopedPermissionPicker({
	types,
	scope,
	state,
	selected,
	onChange,
	newPermissionHref,
}: ScopedPermissionPickerProps) {
	const id = useId();
	const [search, setSearch] = useState("");
	const scopeName = typeName(types, scope);
	const inScope = useMemo(() => typesInScope(types, scope), [types, scope]);
	const outside = useMemo(
		() => typesOutsideScope(types, scope).map((type) => type.name),
		[types, scope],
	);
	const permissions = state.status === "ready" ? state.permissions : [];
	const offered = useMemo(() => {
		const slugs = new Set(inScope.map((type) => type.slug));
		return permissions.filter((permission) =>
			slugs.has(permission.resource_type),
		);
	}, [permissions, inScope]);
	const offeredNames = new Set(offered.map((permission) => permission.name));
	const unavailable =
		state.status === "ready"
			? selected.filter((name) => !offeredNames.has(name))
			: [];
	const term = search.trim().toLowerCase();
	const groups = inScope.map((type) => ({
		type,
		all: offered.filter((permission) => permission.resource_type === type.slug),
	}));
	const visibleGroups = groups
		.map((group) => ({
			...group,
			visible: term
				? group.all.filter(
						(permission) =>
							permission.name.toLowerCase().includes(term) ||
							(permission.description ?? "").toLowerCase().includes(term),
					)
				: group.all,
		}))
		.filter((group) => group.visible.length > 0);
	const emptyTypes = groups
		.filter((group) => group.all.length === 0)
		.map((group) => group.type.name);
	const chosen = new Set(selected);

	const toggle = (name: string, checked: boolean) =>
		onChange(
			checked
				? [...new Set([...selected, name])]
				: selected.filter((item) => item !== name),
		);
	const setGroup = (names: string[], checked: boolean) =>
		onChange(
			checked
				? [...new Set([...selected, ...names])]
				: selected.filter((item) => !names.includes(item)),
		);

	const intro = (
		<div className="min-w-0 [overflow-wrap:anywhere]">
			<Stack gap={2}>
				<Text>
					A role scoped to{" "}
					<Text as="span" weight="semibold">
						{scopeName}
					</Text>{" "}
					can hold the permissions of{" "}
					{inScope.length === 1
						? "that type only"
						: `${inScope.length} types: ${listNames(inScope.map((type) => type.name))}`}
					.
				</Text>
				{outside.length > 0 && (
					<Text tone="muted">
						{listNames(outside)} {outside.length === 1 ? "isn't" : "aren't"}{" "}
						offered: {outside.length === 1 ? "it sits" : "they sit"} above or
						beside {scopeName}.
					</Text>
				)}
			</Stack>
		</div>
	);

	if (state.status === "loading")
		return (
			<Stack gap={4}>
				{intro}
				<output aria-busy="true" aria-label="Loading permissions">
					<Stack gap={3}>
						<Skeleton shape="rect" height="lg" />
						<Skeleton shape="rect" height="lg" />
						<Skeleton shape="rect" height="lg" />
					</Stack>
				</output>
			</Stack>
		);

	if (state.status === "error")
		return (
			<Stack gap={4}>
				{intro}
				<Alert
					tone="critical"
					title="Couldn't load the permissions"
					action={
						<Button size="sm" onClick={state.retry}>
							Try again
						</Button>
					}
				>
					Anchor didn't answer. Check your connection and try again.
				</Alert>
			</Stack>
		);

	return (
		<Stack gap={4}>
			{intro}

			{unavailable.length > 0 && (
				<Alert
					tone="warning"
					title={`Saving removes ${
						unavailable.length === 1
							? "a permission"
							: `${unavailable.length} permissions`
					}`}
				>
					<span className="[overflow-wrap:anywhere]">
						{listNames(unavailable)} {unavailable.length === 1 ? "is" : "are"}{" "}
						scoped above or beside {scopeName}, so this role can't keep{" "}
						{unavailable.length === 1 ? "it" : "them"}.
					</span>
				</Alert>
			)}

			{offered.length === 0 ? (
				<EmptyState
					size="sm"
					title="No permissions to add"
					description={`No permission is scoped to ${scopeName}${
						inScope.length > 1 ? " or the types below it" : ""
					} yet. You can create the role without permissions and add them later.`}
					actions={
						newPermissionHref ? (
							<ButtonLink href={newPermissionHref} size="sm">
								Create a permission
							</ButtonLink>
						) : undefined
					}
				/>
			) : (
				<>
					<Inline justify="between" gap={3}>
						<div className="min-w-0 flex-1 basis-64" data-permission-search>
							<Field label="Search permissions" labelHidden>
								<Input
									leading={<MagnifyingGlassIcon aria-hidden />}
									placeholder="Search permissions"
									value={search}
									onValueChange={setSearch}
								/>
							</Field>
						</div>
						<Text tone="muted" aria-live="polite">
							{selected.filter((name) => offeredNames.has(name)).length} of{" "}
							{offered.length} selected
						</Text>
					</Inline>

					{visibleGroups.length === 0 ? (
						<Text tone="muted">No permission matches “{search.trim()}”.</Text>
					) : (
						<Stack gap={4}>
							{visibleGroups.map(({ type, visible }) => {
								const names = visible.map((permission) => permission.name);
								const all = names.every((name) => chosen.has(name));
								const headingId = `${id}-${type.slug}`;
								return (
									<section
										key={type.slug}
										aria-labelledby={headingId}
										className="min-w-0 overflow-hidden rounded-lg border border-border"
									>
										<div className="flex flex-wrap items-center justify-between gap-2 border-border border-b bg-subtle px-4 py-2.5">
											<Inline gap={2}>
												<h3
													id={headingId}
													className="min-w-0 font-medium text-fg text-sm [overflow-wrap:anywhere]"
												>
													{type.name}
												</h3>
												<Badge variant="outline" size="sm">
													{names.filter((name) => chosen.has(name)).length}/
													{names.length}
												</Badge>
												{type.slug === scope && (
													<Badge tone="accent" size="sm">
														Role scope
													</Badge>
												)}
											</Inline>
											<Button
												size="sm"
												variant="ghost"
												aria-label={`${all ? "Clear" : "Select all"} ${type.name} permissions`}
												onClick={() => setGroup(names, !all)}
											>
												{all ? "Clear" : "Select all"}
											</Button>
										</div>
										<ul className="divide-y divide-border-subtle">
											{visible.map((permission) => (
												<li key={permission.name} className="px-4 py-3">
													<Checkbox
														label={
															<span className="font-mono [overflow-wrap:anywhere]">
																{permission.name}
															</span>
														}
														description={permission.description || undefined}
														checked={chosen.has(permission.name)}
														onCheckedChange={(checked) =>
															toggle(permission.name, checked)
														}
													/>
												</li>
											))}
										</ul>
									</section>
								);
							})}
						</Stack>
					)}

					{!term && emptyTypes.length > 0 && (
						<Text tone="muted" size="xs">
							No permissions scoped to {listNames(emptyTypes)} yet.
						</Text>
					)}
				</>
			)}
		</Stack>
	);
}
