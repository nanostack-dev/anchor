import {
	type ApiError,
	type LicenseFieldResponse,
	LicenseFieldType,
	type LicenseTemplateValues,
	type OrganizationLicenseAdjustRequest,
} from "@/client";
import { formatLicenseNumber } from "./license-field-label";

export type LicenseDraftEntry =
	| { kind: "set"; value: unknown }
	| { kind: "reset" };

/** What a person changed and has not saved, by field name. */
export type LicenseDraft = Record<string, LicenseDraftEntry>;

export interface LicenseFieldState {
	field: LicenseFieldResponse;
	label: string;
	/** What the license holds now. */
	held: unknown;
	/** What the tier gives, or undefined when the tier does not set it. */
	tier: unknown;
	/** What the license will hold once saved. */
	value: unknown;
	/** The control's text, which may not be a valid value yet. */
	input: unknown;
	/** Held apart from the tier: it was set for this organization. */
	isCustom: boolean;
	/** `isCustom` once the draft is saved. */
	willBeCustom: boolean;
	pending: "set" | "reset" | null;
	error?: string;
}

export function isNumericField(type: LicenseFieldType): boolean {
	return type === LicenseFieldType.LIMIT || type === LicenseFieldType.NUMBER;
}

export function sameLicenseValue(a: unknown, b: unknown): boolean {
	return a === b;
}

/**
 * Reads "5000", "5,000" and "5 000". A comma that does not group thousands is
 * refused, so a decimal comma never turns 0,125 into 125.
 */
export function parseLicenseNumber(text: string): number | undefined {
	const compact = text.replace(/\s/g, "");
	if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(compact)) {
		return Number(compact.replaceAll(",", ""));
	}
	return /^-?(\d+\.?\d*|\.\d+)$/.test(compact) ? Number(compact) : undefined;
}

export function licenseNumberBounds(field: LicenseFieldResponse): {
	min?: number;
	max?: number;
} {
	return {
		min:
			field.rules.min ??
			(field.type === LicenseFieldType.LIMIT ? 0 : undefined),
		max: field.rules.max,
	};
}

function describeRange(field: LicenseFieldResponse): string {
	const { min, max } = licenseNumberBounds(field);
	if (min !== undefined && max !== undefined) {
		return `Enter a number from ${formatLicenseNumber(min)} to ${formatLicenseNumber(max)}.`;
	}
	if (min !== undefined)
		return `Enter ${formatLicenseNumber(min)} or a higher number.`;
	if (max !== undefined)
		return `Enter ${formatLicenseNumber(max)} or a lower number.`;
	return "Enter a number.";
}

function checkInput(
	field: LicenseFieldResponse,
	value: unknown,
): string | undefined {
	if (isNumericField(field.type)) {
		const { min, max } = licenseNumberBounds(field);
		return typeof value !== "number" ||
			!Number.isFinite(value) ||
			(min !== undefined && value < min) ||
			(max !== undefined && value > max)
			? describeRange(field)
			: undefined;
	}
	if (field.type === LicenseFieldType.BOOLEAN) return undefined;
	if (typeof value !== "string" || value.trim() === "") return "Enter a value.";
	const length = [...value].length;
	const { min_length: minLength, max_length: maxLength } = field.rules;
	if (minLength !== undefined && length < minLength)
		return `Use at least ${minLength} characters.`;
	if (maxLength !== undefined && length > maxLength)
		return `Use at most ${maxLength} characters.`;
	return undefined;
}

/** What the API refused, by field name, in the words the controls use. */
export function describeRefusedFields(
	fields: LicenseFieldResponse[],
	errors: ApiError[],
): Record<string, string> {
	const refused: Record<string, string> = {};
	for (const error of errors) {
		if (!error.field) continue;
		const field = fields.find((candidate) => candidate.name === error.field);
		refused[error.field] =
			error.metadata?.rule === "pattern" && field?.rules.pattern
				? `This doesn’t match the format the field accepts: ${field.rules.pattern}`
				: error.message;
	}
	return refused;
}

export function describeLicenseField({
	field,
	label,
	values,
	adjustedFields,
	tierValues,
	draft,
	serverErrors,
}: {
	field: LicenseFieldResponse;
	label: string;
	values: LicenseTemplateValues;
	adjustedFields: readonly string[];
	tierValues?: LicenseTemplateValues;
	draft: LicenseDraft;
	serverErrors?: Record<string, string>;
}): LicenseFieldState {
	const held = values[field.name];
	const tier = tierValues?.[field.name];
	const isCustom =
		adjustedFields.includes(field.name) ||
		(tier !== undefined && !sameLicenseValue(held, tier));
	const base = { field, label, held, tier, isCustom };
	const entry = draft[field.name];

	if (entry?.kind === "reset") {
		return {
			...base,
			value: tier,
			input: tier,
			willBeCustom: false,
			pending: "reset",
			error: serverErrors?.[field.name],
		};
	}
	if (entry?.kind === "set") {
		const value =
			isNumericField(field.type) && typeof entry.value === "string"
				? parseLicenseNumber(entry.value)
				: entry.value;
		if (!sameLicenseValue(value, held)) {
			return {
				...base,
				value,
				input: entry.value,
				willBeCustom: true,
				pending: "set",
				error: checkInput(field, value) ?? serverErrors?.[field.name],
			};
		}
		return {
			...base,
			value: held,
			input: entry.value,
			willBeCustom: isCustom,
			pending: null,
		};
	}
	return {
		...base,
		value: held,
		input: held,
		willBeCustom: isCustom,
		pending: null,
	};
}

export function toAdjustRequest(
	states: LicenseFieldState[],
): OrganizationLicenseAdjustRequest {
	const resets = states
		.filter((state) => state.pending === "reset")
		.map((state) => state.field.name);
	return {
		values: Object.fromEntries(
			states
				.filter((state) => state.pending === "set")
				.map((state) => [state.field.name, state.value]),
		),
		...(resets.length > 0 ? { reset_fields: resets } : {}),
	};
}

/**
 * The request that puts the license back as it was, or null when none can. A
 * field set here at the tier's own value cannot be marked as set again: the
 * API records a field only when its value moves.
 */
export function toUndoRequest(
	states: LicenseFieldState[],
	adjustedFields: readonly string[],
): OrganizationLicenseAdjustRequest | null {
	const values: LicenseTemplateValues = {};
	const resets: string[] = [];
	for (const state of states) {
		if (state.pending === null) continue;
		const wasAdjusted = adjustedFields.includes(state.field.name);
		if (wasAdjusted && !sameLicenseValue(state.held, state.value)) {
			values[state.field.name] = state.held;
		} else if (!wasAdjusted && sameLicenseValue(state.held, state.tier)) {
			resets.push(state.field.name);
		} else {
			return null;
		}
	}
	return {
		values,
		...(resets.length > 0 ? { reset_fields: resets } : {}),
	};
}
