import {
	type LicenseFieldResponse,
	LicenseMigrationDifferencePolicy,
	type LicenseTemplateResponse,
	LicenseTemplateStatus,
	type OrganizationLicenseMigrationResponse,
	type OrganizationLicenseSummaryResponse,
} from "@/client";
import { migrateOrganizationLicensesMutation } from "@/client/@tanstack/react-query.gen";
import { FormAlert } from "@/components/common/FormAlert";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Box,
	Button,
	Dialog,
	DialogClose,
	Field,
	ScrollArea,
	Select,
	Stack,
	Switch,
	useToast,
} from "@nanostackorg/design-system";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { CarriedAdjustments } from "./CarriedAdjustments";
import { LicenseMigrationOutcomes } from "./LicenseMigrationOutcomes";
import { TemplateValuesDiff } from "./TemplateValuesDiff";
import { TemplateValuesDiffSummary } from "./TemplateValuesDiffSummary";
import {
	carriedForwardChanges,
	templateValueChanges,
} from "./license-migration-format";

interface LicenseMigrationDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	productId: string;
	selection: OrganizationLicenseSummaryResponse[];
	templates: LicenseTemplateResponse[];
	fields: LicenseFieldResponse[];
	onMigrated?: () => void;
}

/**
 * Moves the selected organizations onto one license template — an
 * organization already licensed is moved, one holding none yet is granted
 * this tier as its first, indistinguishably from the operator's side. See
 * docs/adr/0015-migrate-grants-a-first-license.md.
 *
 * Anchor has no dry run. What stands in for one is the comparison right here
 * between the tier the selection is on and the tier it is moving to, which is
 * the question an operator actually asks — plus the per-organization outcomes
 * the run reports back, which replace the dialog body once it has run.
 */
export function LicenseMigrationDialog({
	open,
	onOpenChange,
	productId,
	selection,
	templates,
	fields,
	onMigrated,
}: LicenseMigrationDialogProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const [targetId, setTargetId] = useState<string | null>(null);
	const [discardDifferences, setDiscardDifferences] = useState(false);
	const [migration, setMigration] =
		useState<OrganizationLicenseMigrationResponse | null>(null);

	const activeTemplates = useMemo(
		() =>
			templates.filter(
				(template) => template.status === LicenseTemplateStatus.ACTIVE,
			),
		[templates],
	);
	const targetItems = useMemo(
		() =>
			activeTemplates.map((template) => ({
				value: template.id,
				label: template.name,
			})),
		[activeTemplates],
	);
	const target = activeTemplates.find((template) => template.id === targetId);

	const templatesById = useMemo(
		() => new Map(templates.map((template) => [template.id, template])),
		[templates],
	);

	/**
	 * Names are snapshotted when the run starts, not read from `selection`:
	 * a successful run clears the selection, and the results list still has to
	 * say which customers moved.
	 */
	const [migratedNames, setMigratedNames] = useState<Record<string, string>>(
		{},
	);

	/**
	 * The tiers the selection is spread across. One is the ordinary case and
	 * lets the dialog show a real before-and-after; several means no single
	 * "from" exists, so only the target's own values can be shown.
	 */
	const sourceTemplates = useMemo(() => {
		const ids = new Set(
			selection
				.map((item) => item.license?.template_id)
				.filter((id): id is string => Boolean(id)),
		);
		return [...ids]
			.map((id) => templatesById.get(id))
			.filter(Boolean) as LicenseTemplateResponse[];
	}, [selection, templatesById]);

	const singleSource =
		sourceTemplates.length === 1 ? sourceTemplates[0] : undefined;

	const tierChanges = useMemo(
		() =>
			target
				? templateValueChanges(singleSource?.values, target.values, fields)
				: [],
		[singleSource, target, fields],
	);

	const carried = useMemo(() => {
		if (!target || discardDifferences) return [];
		return selection
			.map((item) => ({
				organization: item.organization_name,
				changes: carriedForwardChanges(
					item,
					templatesById.get(item.license?.template_id ?? "")?.values,
					target.values,
					fields,
				),
			}))
			.filter((group) => group.changes.length > 0);
	}, [selection, target, templatesById, fields, discardDifferences]);

	const carriedCount = carried.reduce(
		(total, group) => total + group.changes.length,
		0,
	);

	const migrate = useMutation({
		...migrateOrganizationLicensesMutation(),
		onSuccess: (result: OrganizationLicenseMigrationResponse) => {
			setMigration(result);
			void queryClient.invalidateQueries({
				predicate: (query) =>
					(query.queryKey[0] as { _id?: string } | undefined)?._id ===
					"searchOrganizationLicenses",
			});
			if (result.failed > 0) {
				toast.show({
					tone: "warning",
					title: `${result.changed} set, ${result.failed} failed`,
					description: "Review the results.",
				});
			} else {
				toast.show({
					tone: "success",
					title: `${result.changed} organization${result.changed === 1 ? "" : "s"} set to ${target?.name}`,
				});
			}
			onMigrated?.();
		},
	});

	const close = (next: boolean) => {
		onOpenChange(next);
		if (!next) {
			setMigration(null);
			setTargetId(null);
			setDiscardDifferences(false);
			setMigratedNames({});
			migrate.reset();
		}
	};

	const run = () => {
		if (!target) return;
		setMigratedNames(
			Object.fromEntries(
				selection.map((item) => [item.organization_id, item.organization_name]),
			),
		);
		migrate.mutate({
			path: { product_id: productId },
			body: {
				template_id: target.id,
				organization_ids: selection.map((item) => item.organization_id),
				on_difference: discardDifferences
					? LicenseMigrationDifferencePolicy.DISCARD
					: LicenseMigrationDifferencePolicy.CARRY_FORWARD,
			},
		});
	};

	return (
		<Dialog
			open={open}
			onOpenChange={close}
			size="lg"
			title={
				migration
					? "Migration results"
					: `Move ${selection.length} organization${selection.length === 1 ? "" : "s"}`
			}
			description={
				migration
					? `Run at ${new Date(migration.migrated_at).toLocaleString()}. Every organization moved keeps this in its license history.`
					: "The license takes the target tier's values and its provenance is restamped, so the record says which tier the customer is on now."
			}
			onSubmit={
				migration
					? undefined
					: (event) => {
							event.preventDefault();
							run();
						}
			}
			footer={
				migration ? (
					<Button variant="solid" tone="accent" onClick={() => close(false)}>
						Done
					</Button>
				) : (
					<>
						<DialogClose>Cancel</DialogClose>
						<Button
							type="submit"
							variant="solid"
							tone={discardDifferences ? "critical" : "accent"}
							loading={migrate.isPending}
							disabled={!target || selection.length === 0}
						>
							Move {selection.length} organization
							{selection.length === 1 ? "" : "s"}
						</Button>
					</>
				)
			}
		>
			{migration ? (
				<LicenseMigrationOutcomes
					migration={migration}
					organizationNames={migratedNames}
				/>
			) : (
				<Stack gap={5}>
					<ScrollArea label="Organizations to move" maxHeight="sm">
						<ul className="text-sm">
							{selection.map((item) => (
								<li key={item.organization_id}>{item.organization_name}</li>
							))}
						</ul>
					</ScrollArea>

					<Field
						label="Move to tier"
						description="Only active tiers can be moved onto. An archived tier is withdrawn, so nobody new can be put on it."
					>
						<Select
							items={targetItems}
							value={targetId}
							onValueChange={setTargetId}
							placeholder="Select a tier..."
						/>
					</Field>

					{target && (
						<TemplateValuesDiffSummary
							target={target}
							singleSourceName={singleSource?.name}
							sourceCount={sourceTemplates.length}
						>
							<TemplateValuesDiff
								changes={tierChanges}
								fromLabel={singleSource?.name ?? "Current tier"}
								toLabel={target.name}
								emptyMessage={
									singleSource
										? "The two tiers grant exactly the same values."
										: "Select organizations on a single tier to compare the two."
								}
							/>
						</TemplateValuesDiffSummary>
					)}

					{target && (
						<Box border="default" radius="lg" padding={3}>
							<Switch
								label="Discard customer adjustments"
								description={
									discardDifferences
										? `Every selected organization takes ${target.name} exactly, adjustments included. An adjustment made for one customer is lost.`
										: carried.length > 0
											? `Every value moves to ${target.name}, except ${carriedCount} adjustment${carriedCount === 1 ? "" : "s"} held by ${carried.length} organization${carried.length === 1 ? "" : "s"}, which ${carriedCount === 1 ? "is" : "are"} kept.`
											: `No organization in the selection is adjusted, so every one of them takes ${target.name} whole.`
								}
								checked={discardDifferences}
								onCheckedChange={setDiscardDifferences}
							/>
						</Box>
					)}

					{target && !discardDifferences && (
						<CarriedAdjustments groups={carried} tierName={target.name} />
					)}

					<FormAlert
						title="The move did not finish"
						message={
							migrate.isError
								? (getApiErrorMessage(migrate.error) ??
									"The request did not finish. Try again.")
								: null
						}
					/>
				</Stack>
			)}
		</Dialog>
	);
}
