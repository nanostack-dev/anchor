import { LicenseFieldType } from "@/client";
import { Field, Input, Select, Switch } from "@nanostackorg/design-system";
import { useState } from "react";
import type { LicenseFieldState } from "./license-draft";
import { formatLicenseNumber, licenseFieldUnit } from "./license-field-label";

export interface LicenseFieldControlProps {
	state: LicenseFieldState;
	/** The control's name for assistive technology. */
	name: string;
	disabled?: boolean;
	onChange: (value: unknown) => void;
}

/** One license field's value, editable in the control its type needs. */
export function LicenseFieldControl({
	state,
	name,
	disabled,
	onChange,
}: LicenseFieldControlProps) {
	const { field, input, error } = state;

	if (field.type === LicenseFieldType.BOOLEAN) {
		return (
			<Field label={name} labelHidden error={error} disabled={disabled}>
				<Switch checked={Boolean(input)} onCheckedChange={onChange} />
			</Field>
		);
	}

	if (field.type === LicenseFieldType.ENUM) {
		return (
			<Field label={name} labelHidden error={error} disabled={disabled}>
				<Select
					items={(field.rules.values ?? []).map((value) => ({
						value,
						label: value,
					}))}
					value={typeof input === "string" ? input : null}
					onValueChange={onChange}
					placeholder="Select a value"
				/>
			</Field>
		);
	}

	if (field.type === LicenseFieldType.STRING) {
		return (
			<Field label={name} labelHidden error={error} disabled={disabled}>
				<Input
					value={typeof input === "string" ? input : ""}
					onValueChange={(next) => onChange(next)}
				/>
			</Field>
		);
	}

	return (
		<NumberControl
			state={state}
			name={name}
			disabled={disabled}
			onChange={onChange}
		/>
	);
}

/** Groups thousands while nobody types, so 100,000,000 can be read. */
function NumberControl({
	state,
	name,
	disabled,
	onChange,
}: LicenseFieldControlProps) {
	const [focused, setFocused] = useState(false);
	const { field, input, value, error } = state;
	const raw =
		typeof input === "number" || typeof input === "string" ? String(input) : "";
	const shown =
		!focused && !error && typeof value === "number"
			? formatLicenseNumber(value)
			: raw;

	return (
		<Field label={name} labelHidden error={error} disabled={disabled}>
			<Input
				inputMode="decimal"
				autoComplete="off"
				value={shown}
				trailing={licenseFieldUnit(field.name)}
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				onValueChange={(next) => onChange(next)}
			/>
		</Field>
	);
}
