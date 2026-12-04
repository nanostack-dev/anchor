import {
	type LicenseFieldResponse,
	LicenseFieldType,
	type LicenseTemplateValues,
} from "@/client";
import {
	Card,
	DescriptionItem,
	DescriptionList,
	Field,
	Input,
	Select,
	Stack,
	Switch,
	Text,
} from "@nanostackorg/design-system";
import { useMemo } from "react";
import { formatFieldValue, summarizeRules } from "./license-field-format";

interface LicenseValueFieldsProps {
	fields: LicenseFieldResponse[];
	values: LicenseTemplateValues;
	/** Omit for a read-only render — every field then renders as plain text. */
	onChange?: (name: string, value: unknown) => void;
	errors?: Record<string, string>;
	disabled?: boolean;
	/**
	 * A short note per field name, shown under its label. The organization
	 * license form uses it to mark the fields that have come apart from the
	 * tier, which is the thing an operator adjusting one customer needs to see
	 * without leaving the form.
	 */
	notes?: Record<string, string>;
}

/**
 * One input (or, without `onChange`, one plain value) per field the product's
 * license schema declares. Shared by the template form, the template detail
 * view, and the read-only organization license view, so the three surfaces
 * that show "what a license sets" never grow their own copy of the same
 * per-type rendering decision.
 */
export function LicenseValueFields({
	fields,
	values,
	onChange,
	errors,
	disabled,
	notes,
}: LicenseValueFieldsProps) {
	const readOnly = !onChange;
	const enumItemsByField = useMemo(
		() =>
			new Map(
				fields.map((field) => [
					field.id,
					(field.rules.values ?? []).map((value) => ({ value, label: value })),
				]),
			),
		[fields],
	);

	if (fields.length === 0) {
		return (
			<Text tone="muted">
				This product&rsquo;s license schema declares no fields yet.
			</Text>
		);
	}

	const describe = (field: LicenseFieldResponse, withRules = false) => {
		const rules = withRules ? ruleSummary(field) : undefined;
		return field.description || rules || notes?.[field.name] ? (
			<>
				{field.description}
				{rules ? <span className="block">{rules}</span> : null}
				{notes?.[field.name] ? (
					<span className="block">{notes[field.name]}</span>
				) : null}
			</>
		) : undefined;
	};

	if (readOnly) {
		return (
			<Card title="Values" headingLevel={2} aria-label="License values">
				<DescriptionList layout="inline">
					{fields.map((field) => (
						<DescriptionItem
							key={field.id}
							term={
								<Stack gap={0.5}>
									<Text as="span" size="md" mono>
										{field.name}
									</Text>
									{describe(field) && (
										<Text as="span" size="xs" tone="muted">
											{describe(field)}
										</Text>
									)}
								</Stack>
							}
						>
							{formatFieldValue(field.type, values[field.name])}
						</DescriptionItem>
					))}
				</DescriptionList>
			</Card>
		);
	}

	return (
		<div className="max-w-2xl">
			<Card aria-label="License values">
				<Stack gap={5}>
					{fields.map((field) => {
						const value = values[field.name];
						const enumItems = enumItemsByField.get(field.id) ?? [];
						const error = errors?.[field.name];

						return (
							<Field
								key={field.id}
								label={
									<Text as="span" mono>
										{field.name}
									</Text>
								}
								description={describe(field, true)}
								error={error}
								disabled={disabled}
							>
								{field.type === LicenseFieldType.BOOLEAN ? (
									<Switch
										checked={Boolean(value)}
										onCheckedChange={(checked) => onChange(field.name, checked)}
									/>
								) : field.type === LicenseFieldType.ENUM ? (
									<Select
										items={enumItems}
										value={typeof value === "string" ? value : null}
										onValueChange={(v) => onChange(field.name, v)}
										placeholder="Select a value"
									/>
								) : field.type === LicenseFieldType.LIMIT ||
									field.type === LicenseFieldType.NUMBER ? (
									<Input
										type="number"
										value={typeof value === "number" ? value : ""}
										onWheel={(event) => event.currentTarget.blur()}
										onValueChange={(next) =>
											onChange(
												field.name,
												next === "" ? undefined : Number(next),
											)
										}
										min={field.type === LicenseFieldType.LIMIT ? 0 : undefined}
									/>
								) : (
									<Input
										value={typeof value === "string" ? value : ""}
										onValueChange={(next) => onChange(field.name, next)}
									/>
								)}
							</Field>
						);
					})}
				</Stack>
			</Card>
		</div>
	);
}

/** A field's validation rules as one sentence, or nothing when it has none. */
function ruleSummary(field: LicenseFieldResponse): string | undefined {
	const { values: _values, ...rules } = field.rules;
	if (Object.values(rules).every((rule) => rule === undefined || rule === ""))
		return undefined;
	const summary = summarizeRules(field.type, rules);
	return `${summary.charAt(0).toUpperCase()}${summary.slice(1)}.`;
}
