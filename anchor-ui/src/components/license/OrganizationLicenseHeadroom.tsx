import {
	type LicenseFieldResponse,
	LicenseFieldType,
	type LicenseFieldUsageResponse,
	type LicenseTemplateValues,
	type OrganizationLicenseAdjustRequest,
} from "@/client";
import { Box, Card, Heading, Stack, Text } from "@nanostackorg/design-system";
import {
	type FormEvent,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
} from "react";
import { LicenseLimitRow } from "./LicenseLimitRow";
import { LicenseSaveBar } from "./LicenseSaveBar";
import { LicenseSettingRow } from "./LicenseSettingRow";
import {
	type LicenseDraft,
	type LicenseDraftEntry,
	describeLicenseField,
	toAdjustRequest,
	toUndoRequest,
} from "./license-draft";
import { licenseFieldLabels } from "./license-field-label";
import { measureHeadroom, needsAttention } from "./license-headroom";

export interface OrganizationLicenseHeadroomProps {
	fields: LicenseFieldResponse[];
	values: LicenseTemplateValues;
	adjustedFields: readonly string[];
	usage: Record<string, LicenseFieldUsageResponse>;
	tierName: string;
	/** Omit when the tier could not be read: nothing is then compared to it. */
	tierValues?: LicenseTemplateValues;
	draft: LicenseDraft;
	onDraftChange: (draft: LicenseDraft) => void;
	saving?: boolean;
	errorMessage?: string;
	fieldErrors?: Record<string, string>;
	onSave: (
		request: OrganizationLicenseAdjustRequest,
		undo: OrganizationLicenseAdjustRequest | null,
	) => void;
	/** The field whose usage history is open. */
	openField?: string;
	onOpenFieldChange: (field: string | undefined) => void;
	renderHistory?: (field: string, limit: number) => ReactNode;
	/** The license's past changes, above the save bar. */
	children?: ReactNode;
}

function focusFirstInvalid(form: HTMLFormElement | null) {
	form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

/**
 * One organization's license, opened on what is about to run out: each limit
 * with its usage, fullest first, then the fields that have no usage.
 */
export function OrganizationLicenseHeadroom({
	fields,
	values,
	adjustedFields,
	usage,
	tierName,
	tierValues,
	draft,
	onDraftChange,
	saving = false,
	errorMessage,
	fieldErrors,
	onSave,
	openField,
	onOpenFieldChange,
	renderHistory,
	children,
}: OrganizationLicenseHeadroomProps) {
	const formRef = useRef<HTMLFormElement>(null);
	const refusedFields = Object.keys(fieldErrors ?? {}).join();
	useEffect(() => {
		if (refusedFields) focusFirstInvalid(formRef.current);
	}, [refusedFields]);
	const savedField = useRef<string>(undefined);
	const isDirty = Object.keys(draft).length > 0;
	useEffect(() => {
		if (saving || isDirty || !savedField.current) return;
		// The save button is gone, so the next Tab would start from the top.
		if (document.activeElement === document.body) {
			formRef.current
				?.querySelector<HTMLElement>(
					`[data-license-field="${CSS.escape(savedField.current)}"]`,
				)
				?.focus({ preventScroll: true });
		}
		savedField.current = undefined;
	}, [saving, isDirty]);
	const labels = useMemo(
		() => licenseFieldLabels(fields.map((field) => field.name)),
		[fields],
	);
	const states = fields.map((field) =>
		describeLicenseField({
			field,
			label: labels.get(field.name) ?? field.name,
			values,
			adjustedFields,
			tierValues,
			draft,
			serverErrors: fieldErrors,
		}),
	);
	const changes = states.filter((state) => state.pending !== null);

	const usageOf = (name: string) => usage[name]?.usage ?? undefined;
	const heldHeadroom = (name: string) =>
		measureHeadroom(usageOf(name), Number(values[name] ?? 0));

	// Ordered by what the license holds, not by the draft: a row that moved
	// while its handle is dragged would leave the pointer.
	const limits = states
		.filter((state) => state.field.type === LicenseFieldType.LIMIT)
		.sort(
			(a, b) =>
				heldHeadroom(b.field.name).ratio - heldHeadroom(a.field.name).ratio ||
				a.label.localeCompare(b.label),
		);
	const settings = states
		.filter((state) => state.field.type !== LicenseFieldType.LIMIT)
		.sort(
			(a, b) =>
				Number(b.isCustom) - Number(a.isCustom) ||
				a.label.localeCompare(b.label),
		);
	const pressed = limits.filter((state) =>
		needsAttention(heldHeadroom(state.field.name).level),
	).length;

	const edit = (name: string, entry: LicenseDraftEntry | null) => {
		const next = { ...draft };
		if (entry) next[name] = entry;
		else delete next[name];
		onDraftChange(next);
	};
	const actionsFor = (name: string) => ({
		onChange: (value: unknown) => edit(name, { kind: "set", value }),
		onReset: () => edit(name, { kind: "reset" }),
		onUndo: () => edit(name, null),
	});

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (changes.length === 0 || saving) return;
		if (changes.some((change) => change.pending === "set" && change.error)) {
			focusFirstInvalid(formRef.current);
			return;
		}
		savedField.current = changes[0].field.name;
		onSave(toAdjustRequest(changes), toUndoRequest(changes, adjustedFields));
	};

	if (fields.length === 0) {
		return (
			<Stack gap={8}>
				<Text tone="muted">This product’s license has no fields yet.</Text>
				{children}
			</Stack>
		);
	}

	return (
		<form
			ref={formRef}
			onSubmit={submit}
			noValidate
			className="flex flex-col gap-10 [&_:is(input,button)]:scroll-mb-40"
		>
			{limits.length > 0 && (
				<Box as="section" aria-labelledby="license-limits">
					<Stack gap={3}>
						<Stack gap={0.5}>
							<Heading level={2} id="license-limits">
								Limits
							</Heading>
							<Text tone="muted">
								{pressed > 0
									? `${pressed} of ${limits.length} ${limits.length === 1 ? "limit is" : "limits are"} used up or nearly so. Usage past a limit is recorded, not blocked.`
									: limits.some(
												(state) => usageOf(state.field.name) !== undefined,
											)
										? "No limit is close to running out."
										: "No usage has been reported yet."}
							</Text>
						</Stack>
						<Card padding="none">
							<Box as="ul" className="divide-y divide-border-subtle">
								{limits.map((state) => {
									const { name } = state.field;
									const historyOpen = openField === name;
									return (
										<LicenseLimitRow
											key={name}
											state={state}
											usage={usageOf(name)}
											tierName={tierName}
											disabled={saving}
											{...actionsFor(name)}
											historyOpen={historyOpen}
											onToggleHistory={() =>
												onOpenFieldChange(historyOpen ? undefined : name)
											}
											history={
												renderHistory && ((limit) => renderHistory(name, limit))
											}
										/>
									);
								})}
							</Box>
						</Card>
					</Stack>
				</Box>
			)}

			{settings.length > 0 && (
				<Box as="section" aria-labelledby="license-settings">
					<Stack gap={1}>
						<Heading level={2} id="license-settings">
							{limits.length > 0 ? "Everything else" : "License values"}
						</Heading>
						<Box
							as="ul"
							className="grid grid-cols-1 gap-x-12 lg:grid-cols-2 2xl:grid-cols-3"
						>
							{settings.map((state) => (
								<LicenseSettingRow
									key={state.field.name}
									state={state}
									tierName={tierName}
									disabled={saving}
									{...actionsFor(state.field.name)}
								/>
							))}
						</Box>
					</Stack>
				</Box>
			)}

			{children}

			{changes.length > 0 && (
				<LicenseSaveBar
					changes={changes}
					tierName={tierName}
					saving={saving}
					errorMessage={errorMessage}
					onDiscard={() => onDraftChange({})}
				/>
			)}
		</form>
	);
}
