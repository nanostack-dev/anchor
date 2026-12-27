import {
	LicenseChangeType,
	type OrganizationLicenseChangeResponse,
} from "@/client";
import { sameLicenseValue } from "./license-draft";

export function asValueSet(value: unknown): Record<string, unknown> | null {
	if (value === null || value === undefined || typeof value !== "object") {
		return null;
	}
	if (Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

/** Consecutive entries that share a timestamp are one save. */
export function groupHistoryByMoment(
	items: OrganizationLicenseChangeResponse[],
): OrganizationLicenseChangeResponse[][] {
	const groups: OrganizationLicenseChangeResponse[][] = [];
	for (const item of items) {
		const last = groups.at(-1);
		if (last && last[0].changed_at === item.changed_at) {
			last.push(item);
			continue;
		}
		groups.push([item]);
	}
	return groups;
}

export interface LicenseFieldMove {
	field: string;
	from: unknown;
	to: unknown;
	/** The tier the field was given back to, or null when it was set. */
	resetTo: string | null;
}

export interface LicenseMoment {
	/** What happened to the whole license, or null when fields were edited. */
	headline: string | null;
	moves: LicenseFieldMove[];
	/** The whole set the license started with, when nothing came before it. */
	startingValues: Record<string, unknown> | null;
}

/** The fields two whole sets disagree on, by name. */
function movedFields(from: unknown, to: unknown): LicenseFieldMove[] {
	const before = asValueSet(from) ?? {};
	const after = asValueSet(to) ?? {};
	return [...new Set([...Object.keys(before), ...Object.keys(after)])]
		.sort((a, b) => a.localeCompare(b))
		.filter((field) => !sameLicenseValue(before[field], after[field]))
		.map((field) => ({
			field,
			from: before[field],
			to: after[field],
			resetTo: null,
		}));
}

function describeTierMove(from: string | undefined, to: string | undefined) {
	if (!from && !to) return "Moved to another tier";
	return `Moved from ${from ?? "another tier"} to ${to ?? "another tier"}`;
}

export function describeMoment(
	entries: OrganizationLicenseChangeResponse[],
	templateName: (templateId: string) => string | undefined,
): LicenseMoment {
	const first = entries[0];
	const nameOf = (templateId: string | undefined) =>
		templateId ? templateName(templateId) : undefined;
	const tier = nameOf(first.template_id);

	switch (first.type) {
		case LicenseChangeType.INSTANTIATED:
			return {
				headline: `Put on ${tier ?? "a tier"}`,
				moves: [],
				startingValues: asValueSet(first.new_value),
			};
		case LicenseChangeType.SET:
			return first.previous_template_id
				? {
						headline:
							first.previous_template_id === first.template_id
								? `Put back on ${tier ?? "its tier"}`
								: describeTierMove(nameOf(first.previous_template_id), tier),
						moves: movedFields(first.old_value, first.new_value),
						startingValues: null,
					}
				: {
						headline: `Put on ${tier ?? "a tier"}`,
						moves: [],
						startingValues: asValueSet(first.new_value),
					};
		case LicenseChangeType.TEMPLATE_SYNCED:
			return {
				headline: `${tier ?? "The tier"} changed and this license followed`,
				moves: movedFields(first.old_value, first.new_value),
				startingValues: null,
			};
		default:
			return {
				headline: null,
				moves: entries.map((entry) => ({
					field: entry.field ?? "",
					from: entry.old_value,
					to: entry.new_value,
					resetTo:
						entry.type !== LicenseChangeType.RESET
							? null
							: (nameOf(entry.template_id) ?? "the tier"),
				})),
				startingValues: null,
			};
	}
}
