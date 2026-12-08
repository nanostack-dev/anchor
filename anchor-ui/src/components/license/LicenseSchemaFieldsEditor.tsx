import { LicenseFieldType, UsageShape } from "@/client";
import { cn } from "@/lib/utils";
import {
	Box,
	Button,
	Card,
	Field,
	IconButton,
	Inline,
	Input,
	Select,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import {
	CaretRightIcon as ChevronRight,
	ArrowElbowDownLeftIcon as CornerDownLeft,
	PlusIcon as Plus,
	TrashIcon as Trash2,
} from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type CSSProperties, useEffect, useState } from "react";

import { LicenseFieldRulesEditor } from "./LicenseFieldRulesEditor";
import {
	FIELD_TYPES,
	FIELD_TYPE_LABELS,
	summarizeRules,
} from "./license-field-format";
import { type FieldRow, newFieldRow } from "./license-schema-draft";

// Entry is slower than exit: opening is the operator's request and should be
// legible, closing is the system getting out of the way.
const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];
const OPEN_DURATION = 0.2;
const CLOSE_DURATION = 0.15;

const USAGE_SHAPES = [
	{ value: UsageShape.GAUGE, label: "Gauge" },
	{ value: UsageShape.WINDOWED_COUNTER, label: "Windowed counter" },
];

const FIELD_TYPE_ITEMS = FIELD_TYPES.map((value) => ({
	value,
	label: FIELD_TYPE_LABELS[value],
}));

interface LicenseSchemaFieldsEditorProps {
	fields: FieldRow[];
	onChange: (fields: FieldRow[]) => void;
	/** Keyed by `uiKey`, as `validateFieldRows` returns them. */
	errors?: Record<string, string>;
	disabled?: boolean;
}

/**
 * Authors a license schema as a list of one-line fields, expanding only the
 * field being edited.
 *
 * The whole point is that the schema stays readable while it is written: a
 * collapsed row states the field's name, type, and effective rules, so an
 * operator declaring the tenth field can still see the first nine. Enter in a
 * name input commits the row and opens the next one, so a schema can be
 * declared without reaching for the mouse.
 */
export function LicenseSchemaFieldsEditor({
	fields,
	onChange,
	errors = {},
	disabled,
}: LicenseSchemaFieldsEditorProps) {
	const reduceMotion = useReducedMotion();
	// A draft that is already declared opens fully collapsed — the reason to
	// show the schema as a list is to read all of it at once. Only a first
	// field, still blank, opens ready to type into.
	const [expandedKey, setExpandedKey] = useState<string | null>(() =>
		fields.length === 1 && !fields[0].name.trim() ? fields[0].uiKey : null,
	);
	const [autoFocusKey, setAutoFocusKey] = useState<string | null>(null);

	// A submit that fails validation must not leave the offending field folded
	// away behind a summary line.
	const firstErrorKey = fields.find((field) => errors[field.uiKey])?.uiKey;
	useEffect(() => {
		if (firstErrorKey) setExpandedKey(firstErrorKey);
	}, [firstErrorKey]);

	const patchRow = (uiKey: string, patch: Partial<FieldRow>) =>
		onChange(
			fields.map((field) =>
				field.uiKey === uiKey ? { ...field, ...patch } : field,
			),
		);

	// Changing type drops the previous type's rules: the backend rejects a rule
	// that does not apply to the field's type, so carrying them over would only
	// produce a server error later.
	const changeType = (uiKey: string, type: LicenseFieldType) =>
		onChange(
			fields.map((field) =>
				field.uiKey === uiKey
					? { ...field, type, rules: {}, usageShape: undefined }
					: field,
			),
		);

	const insertAfter = (uiKey: string | null) => {
		const row = newFieldRow();
		const at = uiKey ? fields.findIndex((field) => field.uiKey === uiKey) : -1;
		const next = [...fields];
		next.splice(at === -1 ? fields.length : at + 1, 0, row);
		onChange(next);
		setExpandedKey(row.uiKey);
		setAutoFocusKey(row.uiKey);
	};

	const removeRow = (uiKey: string) => {
		onChange(fields.filter((field) => field.uiKey !== uiKey));
		if (expandedKey === uiKey) setExpandedKey(null);
	};

	return (
		<Stack gap={2}>
			<Card padding="none">
				<Box className="divide-y divide-border">
					<AnimatePresence initial={false}>
						{fields.map((field) => {
							const expanded = expandedKey === field.uiKey;
							const error = errors[field.uiKey];
							const name = field.name.trim();

							return (
								<motion.div
									key={field.uiKey}
									initial={reduceMotion ? false : { opacity: 0 }}
									animate={{ opacity: 1 }}
									exit={{
										opacity: 0,
										transition: { duration: CLOSE_DURATION, ease: EASE_OUT },
									}}
									transition={{ duration: OPEN_DURATION, ease: EASE_OUT }}
								>
									<Box
										className={cn(
											"flex items-center gap-1 pr-1.5",
											error && "bg-critical-soft",
										)}
									>
										<button
											type="button"
											className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-2 text-left text-fg outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-border-focus"
											onClick={() =>
												setExpandedKey(expanded ? null : field.uiKey)
											}
											aria-expanded={expanded}
											aria-controls={`${field.uiKey}-detail`}
										>
											<ChevronRight
												aria-hidden
												className={cn(
													"size-3.5 shrink-0 text-fg-muted transition-transform duration-150",
													expanded && "rotate-90",
												)}
											/>
											<Box
												as="span"
												className={cn(
													"w-44 shrink-0 truncate font-mono text-sm",
													!name && "font-sans italic",
												)}
											>
												{name || "New field"}
											</Box>
											<Box
												as="span"
												className="w-24 shrink-0 text-sm text-fg-muted"
											>
												{FIELD_TYPE_LABELS[field.type]}
											</Box>
											<Box
												as="span"
												className="min-w-0 flex-1 truncate text-xs text-fg-muted"
											>
												{summarizeRules(field.type, field.rules)}
											</Box>
										</button>
										<IconButton
											icon={<Trash2 />}
											label={`Remove ${name || "new field"}`}
											tone="critical"
											type="button"
											variant="ghost"
											size="sm"
											onClick={() => removeRow(field.uiKey)}
											disabled={disabled}
										/>
									</Box>

									{/*
									 * `grid-template-rows: 0fr -> 1fr` rather than an animated height:
									 * the height never has to be measured, so a panel whose content
									 * lays out after the animation starts still opens to all of it.
									 * Collapsed content stays mounted but `inert`, which keeps it out
									 * of the tab order and out of the accessibility tree.
									 */}
									<fieldset
										id={`${field.uiKey}-detail`}
										aria-label={`Field ${name || "New field"}`}
										aria-hidden={!expanded}
										inert={!expanded}
										style={
											{
												"--detail-rows": expanded ? "1fr" : "0fr",
											} as CSSProperties
										}
										className="grid grid-rows-[var(--detail-rows)] transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
									>
										<Box className="overflow-hidden">
											<Box className="flex flex-col gap-3 border-t border-border-subtle px-2.5 py-3">
												<Inline gap={2} align="start" wrap={false}>
													<Box className="flex-1">
														<Field label="Name">
															<Input
																mono
																// The row was just opened by the operator; focus is why it opened.
																autoFocus={autoFocusKey === field.uiKey}
																value={field.name}
																onValueChange={(name) =>
																	patchRow(field.uiKey, { name })
																}
																onKeyDown={(e) => {
																	if (e.key !== "Enter") return;
																	e.preventDefault();
																	insertAfter(field.uiKey);
																}}
																placeholder="max_flows"
																maxLength={120}
																aria-invalid={!!error}
																disabled={disabled}
															/>
														</Field>
													</Box>
													<Box className="w-40">
														<Field label="Type">
															<Select
																items={FIELD_TYPE_ITEMS}
																value={field.type}
																onValueChange={(value) =>
																	changeType(
																		field.uiKey,
																		value as LicenseFieldType,
																	)
																}
																disabled={disabled}
															/>
														</Field>
													</Box>
												</Inline>

												<Field label="Description" optional>
													<Input
														value={field.description ?? ""}
														onValueChange={(description) =>
															patchRow(field.uiKey, { description })
														}
														disabled={disabled}
													/>
												</Field>

												{field.type === LicenseFieldType.LIMIT && (
													<Field
														label="Usage shape"
														description="Gauge tracks a current quantity, like active flows. Windowed counter tracks usage over a period, like monthly runs."
														error={
															!!error && !field.usageShape ? error : undefined
														}
														disabled={disabled}
													>
														<Select
															items={USAGE_SHAPES}
															value={field.usageShape ?? null}
															onValueChange={(value) =>
																patchRow(field.uiKey, {
																	usageShape:
																		(value as UsageShape | null) ?? undefined,
																})
															}
															placeholder="Choose usage shape"
															disabled={disabled}
														/>
													</Field>
												)}

												{field.type !== LicenseFieldType.BOOLEAN && (
													<LicenseFieldRulesEditor
														idPrefix={field.uiKey}
														type={field.type}
														rules={field.rules}
														onChange={(rules) =>
															patchRow(field.uiKey, { rules })
														}
														disabled={disabled}
													/>
												)}

												{error &&
													!(
														field.type === LicenseFieldType.LIMIT &&
														!field.usageShape
													) && <Text tone="critical">{error}</Text>}
											</Box>
										</Box>
									</fieldset>
								</motion.div>
							);
						})}
					</AnimatePresence>
				</Box>
			</Card>

			<Inline gap={3} justify="between">
				<Inline gap={3}>
					<Button
						leading={<Plus />}
						type="button"
						size="sm"
						onClick={() => insertAfter(fields.at(-1)?.uiKey ?? null)}
						disabled={disabled}
					>
						Add field
					</Button>
					<Text as="span" size="xs" tone="muted" tabular>
						{`${fields.length} ${fields.length === 1 ? "field" : "fields"}`}
					</Text>
				</Inline>
				<Box
					as="span"
					className="flex items-center gap-1.5 text-xs text-fg-muted"
				>
					<CornerDownLeft aria-hidden className="size-3" />
					Enter in a name adds the next field
				</Box>
			</Inline>
		</Stack>
	);
}
