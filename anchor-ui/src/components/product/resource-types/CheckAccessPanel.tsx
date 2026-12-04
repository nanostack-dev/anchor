import "./resource-type-canvas.css";

import {
	type AccessEvaluationResponse,
	AccessSubjectType,
	type OrganizationMemberResponse,
	type ProductOrganizationResponse,
	type ProductResourcePermissionResponse,
	type ResourceResponse,
	ResourceSortField,
	evaluateAccess,
	getResource,
	searchOrganizationMembers,
	searchProductOrganizations,
	searchProductResourcePermissions,
	searchResources,
} from "@/client";
import { apiErrorHasCode, getErrorDetail } from "@/lib/api-error";
import {
	Alert,
	Box,
	Button,
	Card,
	Field,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { ResourceTypeSelect } from "./ResourceTypeSelect";
import { SEARCH_PAGE, SearchPicker } from "./SearchPicker";
import {
	type AccessHighlight,
	type Chain,
	type ChainLink,
	type CheckQuestion,
	type Explanation,
	type Grant,
	ORGANIZATION,
	explain,
	highlightOf,
	subjectLink,
	typeName,
	walkChain,
} from "./access-explainer";
import type { TreeType } from "./resource-type-tree";

const UNAVAILABLE = "ACCESS_DECISIONS_UNAVAILABLE";

export interface CheckResult {
	question: CheckQuestion;
	decision: AccessEvaluationResponse;
	chain: Chain | null;
}

function memberLabel(member: OrganizationMemberResponse) {
	return member.name?.trim() || member.email;
}

// The canvas keyframes (resource-type-canvas.css); reduced motion keeps the fade.
const RESULT_MOTION =
	"animate-[resource-type-enter_150ms_cubic-bezier(0.23,1,0.32,1)_both] motion-reduce:animate-[resource-type-fade_150ms_cubic-bezier(0.23,1,0.32,1)_both]";

// No granted_by means Anchor couldn't read its tables; an empty list means a
// change is still syncing to the decisions.
function unexplained(grants: Grant[] | null) {
	return grants
		? "Anchor couldn't name the role yet: a change is still reaching the decisions. Check again in a moment."
		: "Anchor couldn't read what granted it.";
}

function PathLine({
	links,
	complete,
	grants,
	types,
}: {
	links: ChainLink[];
	complete: boolean;
	grants: Map<string, string[]>;
	types: TreeType[];
}) {
	return (
		<Box
			as="ol"
			aria-label="Path from the resource to the Organization"
			className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-fg text-sm"
		>
			{links.map((link, index) => {
				const holders = grants.get(`${link.type}:${link.id}`) ?? [];
				return (
					<Box
						as="li"
						key={`${link.type}:${link.id}`}
						className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5"
					>
						<Box as="span" className="min-w-0 [overflow-wrap:anywhere]">
							{index > 0 && (
								<Box as="span" aria-hidden className="text-fg-muted">
									{"→ "}
								</Box>
							)}
							<Box as="span" className="font-medium">
								{link.name}
							</Box>
							<Box as="span" className="text-fg-muted">
								{` (${typeName(types, link.type)})`}
							</Box>
						</Box>
						{holders.map((holder, holderIndex) => (
							<Box
								as="span"
								key={`${holderIndex}-${holder}`}
								className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 font-medium text-success-text text-xs"
							>
								<Box as="span" aria-hidden>
									◀
								</Box>
								<Box as="span" className="sr-only">
									granted by
								</Box>
								<Box as="span" className="min-w-0 [overflow-wrap:anywhere]">
									{holder}
								</Box>
							</Box>
						))}
					</Box>
				);
			})}
			{!complete && (
				<Box as="li" className="inline-flex items-center gap-1.5">
					<Box as="span" aria-hidden className="text-fg-muted">
						→
					</Box>
					<Text as="span" tone="muted" size="sm">
						more levels above
					</Text>
				</Box>
			)}
		</Box>
	);
}

export function AccessDecision({
	result,
	explanation,
	types,
	label = "Access decision",
	onShowPath,
}: {
	result: CheckResult;
	explanation: Explanation;
	types: TreeType[];
	label?: string;
	onShowPath?: () => void;
}) {
	const { question, chain } = result;
	const subject = subjectLink(question);
	const links = chain?.links ?? [subject];
	const grants = new Map<string, string[]>();
	if (explanation.decision === "allowed")
		for (const grant of explanation.grants ?? []) {
			const key = `${grant.link.type}:${grant.link.id}`;
			grants.set(key, [...(grants.get(key) ?? []), grant.holder]);
		}
	const path = (
		<Stack gap={2}>
			<Box className="flex flex-wrap items-center justify-between gap-2">
				<Text weight="medium" size="sm">
					Path, highlighted on the canvas
				</Text>
				{onShowPath && (
					<Button size="sm" variant="ghost" onClick={onShowPath}>
						Show on the canvas
					</Button>
				)}
			</Box>
			<PathLine
				links={links}
				complete={chain?.complete ?? true}
				grants={grants}
				types={types}
			/>
			{!chain && (
				<Text tone="muted" size="sm">
					Anchor didn't return the resource's ancestors, so only its own type is
					highlighted.
				</Text>
			)}
		</Stack>
	);

	if (explanation.decision === "allowed")
		return (
			<Box as="section" aria-label={label} className={RESULT_MOTION}>
				<Stack gap={4}>
					<Alert tone="success" title="Allowed" live="off">
						<Stack gap={3}>
							<Box as="span" className="[overflow-wrap:anywhere]">
								{`${question.member.label} has ${question.permission.name} on ${subject.name}.`}
							</Box>
							{explanation.grants?.length ? (
								<Stack as="ul" gap={2} aria-label="Granted by">
									{explanation.grants.map((grant) => (
										<Box
											as="li"
											key={`${grant.kind}-${grant.id}-${grant.link.type}-${grant.link.id}`}
											className="[overflow-wrap:anywhere]"
										>
											<Box as="span" className="font-medium">
												{grant.holder}
											</Box>
											{` ${grant.kind === "api_key" ? "API key" : "role"} on ${typeName(types, grant.link.type)} ${grant.link.name}`}
										</Box>
									))}
								</Stack>
							) : (
								<Box as="span">{unexplained(explanation.grants)}</Box>
							)}
						</Stack>
					</Alert>
					{path}
				</Stack>
			</Box>
		);

	return (
		<Box as="section" aria-label={label} className={RESULT_MOTION}>
			<Stack gap={4}>
				<Alert tone="critical" title="Denied" live="off">
					<Stack gap={2}>
						<Box as="span" className="[overflow-wrap:anywhere]">
							{explanation.title}
						</Box>
						<Box as="span" className="[overflow-wrap:anywhere]">
							{explanation.detail}
						</Box>
						<Box as="span" className="font-mono text-xs">
							{explanation.reason}
						</Box>
					</Stack>
				</Alert>
				{path}
			</Stack>
		</Box>
	);
}

export interface CheckAccessPanelProps {
	productId: string;
	types: TreeType[];
	onHighlight: (highlight: AccessHighlight | null) => void;
	onShowPath?: () => void;
}

export function CheckAccessPanel({
	productId,
	types,
	onHighlight,
	onShowPath,
}: CheckAccessPanelProps) {
	const [organization, setOrganization] =
		useState<ProductOrganizationResponse | null>(null);
	const [member, setMember] = useState<OrganizationMemberResponse | null>(null);
	const [permission, setPermission] =
		useState<ProductResourcePermissionResponse | null>(null);
	const [resourceType, setResourceType] = useState("");
	const [resource, setResource] = useState<ResourceResponse | null>(null);

	const check = useMutation({
		mutationFn: async (question: CheckQuestion): Promise<CheckResult> => {
			const organizationId = question.organization.id;
			const subject = question.resource;
			const [decision, chain] = await Promise.allSettled([
				evaluateAccess({
					path: { product_id: productId },
					body: {
						subject: {
							type: AccessSubjectType.USER,
							id: question.member.externalId,
						},
						action: { name: question.permission.name },
						resource: subject
							? {
									type: subject.type,
									id: subject.id,
									properties: { organization_id: organizationId },
								}
							: { type: ORGANIZATION, id: organizationId },
						options: { explain: true },
					},
					throwOnError: true,
				}),
				walkChain(question, async (parent) => {
					const { data } = await getResource({
						path: {
							product_id: productId,
							organization_id: organizationId,
							resource_type: parent.type,
							resource_id: parent.id,
						},
						throwOnError: true,
					});
					return data;
				}),
			]);
			if (decision.status === "rejected") throw decision.reason;
			return {
				question,
				decision: decision.value.data,
				chain: chain.status === "fulfilled" ? chain.value : null,
			};
		},
	});

	const explanation = check.data
		? explain(
				check.data.decision,
				check.data.question,
				check.data.chain?.links ?? [subjectLink(check.data.question)],
				types,
			)
		: null;
	const highlight =
		explanation && check.data
			? highlightOf(
					explanation,
					check.data.chain?.links ?? [subjectLink(check.data.question)],
				)
			: null;
	const highlightKey = highlight ? JSON.stringify(highlight) : "";
	const latestHighlight = useRef(highlight);
	latestHighlight.current = highlight;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the key captures the highlight's content
	useEffect(() => {
		onHighlight(latestHighlight.current);
	}, [highlightKey, onHighlight]);
	useEffect(() => () => onHighlight(null), [onHighlight]);

	const changed = () => check.reset();
	const choosesOrganization = resourceType === ORGANIZATION;
	const question: CheckQuestion | null =
		organization &&
		member?.external_id &&
		permission &&
		resourceType &&
		(choosesOrganization || resource)
			? {
					organization: { id: organization.id, name: organization.name },
					member: {
						label: memberLabel(member),
						externalId: member.external_id,
					},
					permission: {
						name: permission.name,
						scope: permission.resource_type,
					},
					resource: choosesOrganization ? null : resource,
				}
			: null;
	const unavailable =
		check.isError && apiErrorHasCode(check.error, UNAVAILABLE);
	const typeLabel = resourceType ? typeName(types, resourceType) : "";
	const announcement = check.isPending
		? "Checking access…"
		: explanation?.decision === "allowed"
			? `Allowed. ${
					explanation.grants?.length
						? explanation.grants
								.map((grant) => `${grant.holder} on ${grant.link.name}`)
								.join(", ")
						: unexplained(explanation.grants)
				}`
			: explanation?.decision === "denied"
				? `Denied. ${explanation.title}`
				: "";

	return (
		<div className="min-w-0">
			<Card
				as="section"
				headingLevel={2}
				padding="sm"
				title="Check access"
				description="Ask whether a member holds a permission on a resource, and see the role that grants it."
			>
				<Stack gap={4}>
					<Field label="Organization">
						<SearchPicker<ProductOrganizationResponse>
							id="check-access-organization"
							placeholder="Search organizations"
							listLabel="Organizations"
							value={organization}
							onChange={(next) => {
								setOrganization(next);
								setMember(null);
								setResource(null);
								changed();
							}}
							queryKey={["check-access", productId, "organizations"]}
							search={async (term, signal) => {
								const { data } = await searchProductOrganizations({
									path: { product_id: productId },
									body: {
										full_text_search: term || undefined,
										sort_by: "name",
										pagination: { limit: SEARCH_PAGE },
									},
									signal,
									throwOnError: true,
								});
								return data.items;
							}}
							itemKey={(item) => item.id}
							itemLabel={(item) => item.name}
							noMatch="No organization matches."
							nothing="This product has no organizations yet."
							failure="Anchor didn't return the organizations."
						/>
					</Field>

					<Field label="Member">
						<SearchPicker<OrganizationMemberResponse>
							id="check-access-member"
							placeholder={
								organization
									? "Search members by name or email"
									: "Choose an organization first"
							}
							listLabel="Members"
							value={member}
							disabled={!organization}
							onChange={(next) => {
								setMember(next);
								changed();
							}}
							queryKey={[
								"check-access",
								productId,
								"members",
								organization?.id,
							]}
							search={async (term, signal) => {
								if (!organization) return [];
								const { data } = await searchOrganizationMembers({
									path: {
										product_id: productId,
										organization_id: organization.id,
									},
									body: {
										full_text_search: term || undefined,
										sort_by: "email",
										pagination: { limit: SEARCH_PAGE },
									},
									signal,
									throwOnError: true,
								});
								return data.items;
							}}
							itemKey={(item) => item.product_user_id}
							itemLabel={memberLabel}
							itemDetail={(item) => (item.name ? item.email : undefined)}
							itemBlocked={(item) =>
								item.external_id
									? undefined
									: `${item.name ? `${item.email} · ` : ""}No external ID yet, so Anchor can't name them in a check.`
							}
							noMatch="No member matches."
							nothing={
								organization
									? `${organization.name} has no members yet.`
									: "Choose an organization first."
							}
							failure="Anchor didn't return the members."
						/>
					</Field>

					<Field label="Permission">
						<SearchPicker<ProductResourcePermissionResponse>
							id="check-access-permission"
							placeholder="Search permissions"
							listLabel="Permissions"
							value={permission}
							onChange={(next) => {
								setPermission(next);
								changed();
							}}
							queryKey={["check-access", productId, "permissions"]}
							search={async (term, signal) => {
								const { data } = await searchProductResourcePermissions({
									path: { product_id: productId },
									body: {
										full_text_search: term || undefined,
										sort_by: "name",
										pagination: { limit: SEARCH_PAGE },
									},
									signal,
									throwOnError: true,
								});
								return data.items;
							}}
							itemKey={(item) => item.name}
							itemLabel={(item) => item.name}
							itemDetail={(item) =>
								`Scoped to ${typeName(types, item.resource_type)}`
							}
							noMatch="No permission matches."
							nothing="This product has no permissions yet."
							failure="Anchor didn't return the permissions."
						/>
					</Field>

					<Field
						label="Resource type"
						description={
							choosesOrganization
								? organization
									? `Checks ${organization.name} itself.`
									: "Checks the Organization itself."
								: undefined
						}
					>
						<ResourceTypeSelect
							id="check-access-resource-type"
							productId={productId}
							value={resourceType}
							placeholder="Choose the resource's type"
							onChange={(slug) => {
								setResourceType(slug);
								setResource(null);
								changed();
							}}
						/>
					</Field>

					{resourceType && !choosesOrganization && (
						<Field label="Resource">
							<SearchPicker<ResourceResponse>
								id="check-access-resource"
								placeholder={
									organization
										? `Search ${typeLabel} resources by name`
										: "Choose an organization first"
								}
								listLabel="Resources"
								value={resource}
								disabled={!organization}
								onChange={(next) => {
									setResource(next);
									changed();
								}}
								queryKey={[
									"check-access",
									productId,
									"resources",
									organization?.id,
									resourceType,
								]}
								search={async (term, signal) => {
									if (!organization) return [];
									const { data } = await searchResources({
										path: {
											product_id: productId,
											organization_id: organization.id,
										},
										body: {
											filter: {
												resource_types: [resourceType],
												name_contains: term || undefined,
											},
											sort_by: ResourceSortField.NAME,
											pagination: { limit: SEARCH_PAGE },
										},
										signal,
										throwOnError: true,
									});
									return data.items;
								}}
								itemKey={(item) => `${item.type}:${item.id}`}
								itemLabel={(item) => item.name}
								itemDetail={(item) => item.id}
								noMatch={`No ${typeLabel} matches.`}
								nothing={
									organization
										? `${organization.name} has no registered ${typeLabel} resources.`
										: "Choose an organization first."
								}
								failure="Anchor didn't return the resources."
							/>
						</Field>
					)}

					<div className="flex flex-wrap items-center gap-3">
						<Button
							variant="solid"
							tone="accent"
							loading={check.isPending}
							disabled={!question}
							onClick={() => question && check.mutate(question)}
						>
							Check
						</Button>
						{!question && !check.isPending && (
							<Text tone="muted" size="sm">
								Choose an organization, a member, a permission and a resource.
							</Text>
						)}
					</div>

					<output aria-live="polite" className="sr-only">
						{announcement}
					</output>

					{unavailable && check.variables && (
						<Alert
							tone="warning"
							live="assertive"
							title="Access decisions are unavailable right now"
							action={
								<Button
									size="sm"
									onClick={() =>
										check.variables && check.mutate(check.variables)
									}
								>
									Try again
								</Button>
							}
						>
							Anchor's decision store didn't answer, so it made no decision. Try
							again in a moment.
						</Alert>
					)}

					{check.isError && !unavailable && check.variables && (
						<Alert
							tone="critical"
							live="assertive"
							title="Anchor didn't check access"
							action={
								<Button
									size="sm"
									onClick={() =>
										check.variables && check.mutate(check.variables)
									}
								>
									Try again
								</Button>
							}
						>
							<span className="[overflow-wrap:anywhere]">
								{getErrorDetail(check.error) ??
									"Check your connection and try again."}
							</span>
						</Alert>
					)}

					{check.data && explanation && (
						<AccessDecision
							result={check.data}
							explanation={explanation}
							types={types}
							onShowPath={onShowPath}
						/>
					)}
				</Stack>
			</Card>
		</div>
	);
}
