import {
	type ProductUserResponse,
	ProductUserStatus,
	reactivateProductUser,
	suspendOrganization,
	suspendProductUser,
} from "@/client";
import { SuspensionReasonDialog } from "@/components/suspension/SuspensionReasonDialog";
import { invalidateSuspensionQueries } from "@/components/suspension/invalidate-suspension-queries";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Alert,
	Button,
	Checkbox,
	CheckboxGroup,
	FieldGroup,
	Inline,
	ScrollArea,
	Spinner,
	Stack,
	Text,
	useToast,
} from "@nanostackorg/design-system";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
	SOLE_MEMBER_SCAN_LIMIT,
	useSoleMemberOrganizations,
} from "./useSoleMemberOrganizations";

interface ProductUserSuspensionDialogProps {
	productId: string;
	user: ProductUserResponse;
	onOpenChange: (open: boolean) => void;
}

interface FailedChange {
	id: string;
	name: string;
	message: string;
}

interface PartialOutcome {
	userEmail: string;
	changedOrganizations: number;
	failed: FailedChange[];
}

const SCROLL_PAST = 6;

export function ProductUserSuspensionDialog({
	productId,
	user,
	onOpenChange,
}: ProductUserSuspensionDialogProps) {
	const toast = useToast();
	const queryClient = useQueryClient();
	const suspended = user.status === ProductUserStatus.SUSPENDED;
	const soleMember = useSoleMemberOrganizations(productId, user.id, !suspended);
	const [selected, setSelected] = useState<string[]>([]);
	const [outcome, setOutcome] = useState<PartialOutcome | null>(null);
	const [changedOrganizationIds, setChangedOrganizationIds] = useState<
		Set<string>
	>(new Set());
	const preselected = useRef(false);

	useEffect(() => {
		if (preselected.current || !soleMember.data) return;
		preselected.current = true;
		setSelected(soleMember.data.organizations.map((org) => org.id));
	}, [soleMember.data]);

	const organizations = soleMember.data?.organizations ?? [];
	const remaining = organizations.filter(
		(org) => selected.includes(org.id) && !changedOrganizationIds.has(org.id),
	).length;
	const userPath = { product_id: productId, product_user_id: user.id };

	async function reactivate(reason: string) {
		await reactivateProductUser({
			path: userPath,
			body: { reason },
			throwOnError: true,
		});
		await invalidateSuspensionQueries(queryClient);
		toast.show({ tone: "success", title: "User reactivated" });
		return "close" as const;
	}

	async function suspend(reason: string) {
		await suspendProductUser({
			path: userPath,
			body: { reason },
			throwOnError: true,
		});
		const pending = organizations.filter(
			(org) => selected.includes(org.id) && !changedOrganizationIds.has(org.id),
		);
		const results = await Promise.allSettled(
			pending.map((org) =>
				suspendOrganization({
					path: { product_id: productId, organization_id: org.id },
					body: { reason },
					throwOnError: true,
				}),
			),
		);
		await invalidateSuspensionQueries(queryClient);

		const nowChanged = new Set(changedOrganizationIds);
		const failed: FailedChange[] = [];
		results.forEach((result, index) => {
			const org = pending[index];
			if (result.status === "fulfilled") {
				nowChanged.add(org.id);
			} else {
				failed.push({
					id: org.id,
					name: org.name,
					message:
						getApiErrorMessage(result.reason) ??
						"The request did not go through.",
				});
			}
		});
		setChangedOrganizationIds(nowChanged);

		const changedCount = organizations.filter((org) =>
			nowChanged.has(org.id),
		).length;
		if (failed.length > 0) {
			setOutcome({
				userEmail: user.email,
				changedOrganizations: changedCount,
				failed,
			});
			return "stay" as const;
		}
		toast.show({
			tone: "success",
			title: "User suspended",
			description:
				changedCount > 0
					? `Also suspended ${organizationCount(changedCount)}.`
					: undefined,
		});
		return "close" as const;
	}

	return (
		<SuspensionReasonDialog
			action={suspended ? "reactivate" : "suspend"}
			title={suspended ? `Reactivate ${user.email}` : `Suspend ${user.email}`}
			consequence={
				suspended
					? "The user can sign in again with the memberships and roles they had."
					: "This signs the user out and blocks every request from them until they are reactivated."
			}
			confirmLabel={
				suspended
					? "Reactivate user"
					: outcome && remaining > 0
						? `Retry ${organizationCount(remaining)}`
						: "Suspend user"
			}
			failureMessage={
				suspended
					? "The user was not reactivated."
					: "The user was not suspended."
			}
			confirmDisabled={!suspended && soleMember.isPending}
			record={suspended ? user.suspension : null}
			onOpenChange={onOpenChange}
			onConfirm={suspended ? reactivate : suspend}
			outcome={outcome ? <PartialOutcomeAlert outcome={outcome} /> : null}
		>
			{suspended ? null : (
				<SoleMemberOrganizationsField
					state={soleMember}
					selected={selected}
					onSelectedChange={setSelected}
					changed={changedOrganizationIds}
				/>
			)}
		</SuspensionReasonDialog>
	);
}

function SoleMemberOrganizationsField({
	state,
	selected,
	onSelectedChange,
	changed,
}: {
	state: ReturnType<typeof useSoleMemberOrganizations>;
	selected: string[];
	onSelectedChange: (selected: string[]) => void;
	changed: Set<string>;
}) {
	if (state.isPending) {
		return (
			<Inline gap={2}>
				<Spinner size="sm" label="" />
				<Text tone="muted" size="sm">
					Looking for organizations where this user is the only member
				</Text>
			</Inline>
		);
	}
	if (state.isError) {
		return (
			<Alert
				tone="warning"
				title="Could not check this user’s organizations"
				action={
					<Button size="sm" onClick={() => void state.refetch()}>
						Retry
					</Button>
				}
			>
				You can still suspend the user, then suspend the organizations where
				they are the only member from the Organizations page.
			</Alert>
		);
	}
	const { organizations, scanned, total } = state.data;
	const truncated = scanned < total;
	const truncationNote = truncated
		? `Checked the first ${SOLE_MEMBER_SCAN_LIMIT} of this user’s ${total} organizations. Suspend others from the Organizations page.`
		: undefined;
	if (organizations.length === 0) {
		return (
			<Text tone="muted" size="sm">
				{truncationNote ??
					"This user is not the only member of any organization."}
			</Text>
		);
	}
	const checkboxes = (
		<CheckboxGroup value={selected} onValueChange={onSelectedChange}>
			{organizations.map((org) => (
				<Checkbox
					key={org.id}
					value={org.id}
					label={org.name}
					disabled={changed.has(org.id)}
					description={changed.has(org.id) ? "Suspended" : undefined}
				/>
			))}
		</CheckboxGroup>
	);
	return (
		<FieldGroup
			legend="Also suspend organizations where this user is the only member"
			description={truncationNote}
		>
			{organizations.length > SCROLL_PAST ? (
				<ScrollArea label="Organizations to suspend" maxHeight="sm">
					{checkboxes}
				</ScrollArea>
			) : (
				checkboxes
			)}
		</FieldGroup>
	);
}

function organizationCount(count: number) {
	return count === 1 ? "1 organization" : `${count} organizations`;
}

function PartialOutcomeAlert({ outcome }: { outcome: PartialOutcome }) {
	const { userEmail, changedOrganizations, failed } = outcome;
	return (
		<Alert
			tone="warning"
			live="assertive"
			title={`${organizationCount(failed.length)} not suspended`}
		>
			<Stack gap={2}>
				<span className="break-words">
					{changedOrganizations > 0
						? `${userEmail} and ${organizationCount(changedOrganizations)} are suspended.`
						: `${userEmail} is suspended.`}
				</span>
				<ul className="list-disc pl-5">
					{failed.map((failure) => (
						<li key={failure.id} className="break-words">
							{failure.name}: {failure.message}
						</li>
					))}
				</ul>
			</Stack>
		</Alert>
	);
}
