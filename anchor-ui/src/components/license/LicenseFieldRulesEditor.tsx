import { type LicenseFieldRules, LicenseFieldType } from "@/client";
import { Box, Field, Input, Text } from "@nanostackorg/design-system";
import { useState } from "react";

interface LicenseFieldRulesEditorProps {
	idPrefix: string;
	type: LicenseFieldType;
	rules: LicenseFieldRules;
	onChange: (rules: LicenseFieldRules) => void;
	disabled?: boolean;
}

function numberOrUndefined(raw: string): number | undefined {
	if (raw.trim() === "") return undefined;
	const n = Number(raw);
	return Number.isNaN(n) ? undefined : n;
}

function parseAllowedValues(text: string): string[] {
	return text
		.split(",")
		.map((value) => value.trim())
		.filter(Boolean);
}

/** Keeps the text as typed while it still means `values`: rewriting it would take back each comma. */
function AllowedValuesInput({
	values,
	onChange,
	disabled,
}: {
	values: string[];
	onChange: (values: string[]) => void;
	disabled?: boolean;
}) {
	const [typed, setTyped] = useState("");
	const joined = values.join(", ");
	return (
		<Input
			value={parseAllowedValues(typed).join(", ") === joined ? typed : joined}
			onValueChange={(text) => {
				setTyped(text);
				onChange(parseAllowedValues(text));
			}}
			placeholder="free, pro, enterprise"
			disabled={disabled}
		/>
	);
}

/**
 * Rule inputs conditioned on a license field's type — only the rules the
 * backend evaluator applies for that type (`internal/license/rules`) are
 * shown, so a form can never submit a rule the server would reject as
 * inapplicable.
 */
export function LicenseFieldRulesEditor({
	type,
	rules,
	onChange,
	disabled,
}: LicenseFieldRulesEditorProps) {
	if (type === LicenseFieldType.LIMIT || type === LicenseFieldType.NUMBER) {
		return (
			<Box className="grid grid-cols-2 gap-3">
				<Field label="Min">
					<Input
						type="number"
						value={rules.min ?? ""}
						onValueChange={(value) =>
							onChange({ ...rules, min: numberOrUndefined(value) })
						}
						placeholder="No minimum"
						disabled={disabled}
					/>
				</Field>
				<Field label="Max">
					<Input
						type="number"
						value={rules.max ?? ""}
						onValueChange={(value) =>
							onChange({ ...rules, max: numberOrUndefined(value) })
						}
						placeholder="No maximum"
						disabled={disabled}
					/>
				</Field>
			</Box>
		);
	}

	if (type === LicenseFieldType.STRING) {
		return (
			<Box className="grid grid-cols-3 gap-3">
				<Box className="col-span-3">
					<Field label="Pattern (regular expression)">
						<Input
							mono
							value={rules.pattern ?? ""}
							onValueChange={(value) =>
								onChange({ ...rules, pattern: value || undefined })
							}
							placeholder="No pattern"
							disabled={disabled}
						/>
					</Field>
				</Box>
				<Field label="Min length">
					<Input
						type="number"
						min={0}
						value={rules.min_length ?? ""}
						onValueChange={(value) =>
							onChange({ ...rules, min_length: numberOrUndefined(value) })
						}
						placeholder="None"
						disabled={disabled}
					/>
				</Field>
				<Field label="Max length">
					<Input
						type="number"
						min={0}
						value={rules.max_length ?? ""}
						onValueChange={(value) =>
							onChange({ ...rules, max_length: numberOrUndefined(value) })
						}
						placeholder="None"
						disabled={disabled}
					/>
				</Field>
			</Box>
		);
	}

	if (type === LicenseFieldType.ENUM) {
		return (
			<Field label="Allowed values (comma-separated)">
				<AllowedValuesInput
					values={rules.values ?? []}
					onChange={(values) => onChange({ ...rules, values })}
					disabled={disabled}
				/>
			</Field>
		);
	}

	return (
		<Text size="xs" tone="muted">
			Boolean fields take no validation rules.
		</Text>
	);
}
