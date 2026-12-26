import { formatLicenseNumber } from "./license-field-label";
import { niceCeiling } from "./license-usage-status";

export type HeadroomLevel = "unreported" | "room" | "near" | "full" | "over";

export interface Headroom {
	level: HeadroomLevel;
	/** Usage over the limit: 1 is full. */
	ratio: number;
	summary: string;
}

const nearRatio = 0.9;

export function measureHeadroom(
	usage: number | null | undefined,
	limit: number,
): Headroom {
	if (typeof usage !== "number") {
		return { level: "unreported", ratio: -1, summary: "No usage reported" };
	}
	const used = `${formatLicenseNumber(usage)} used`;
	const ratio =
		limit > 0 ? usage / limit : usage > 0 ? Number.POSITIVE_INFINITY : 1;
	if (usage > limit) {
		return {
			level: "over",
			ratio,
			summary: `${used}, ${formatLicenseNumber(usage - limit)} over`,
		};
	}
	if (usage === limit) {
		return { level: "full", ratio, summary: `${used}, none left` };
	}
	return {
		level: ratio >= nearRatio ? "near" : "room",
		ratio,
		summary: `${used}, ${formatLicenseNumber(limit - usage)} left`,
	};
}

export function needsAttention(level: HeadroomLevel): boolean {
	return level === "near" || level === "full" || level === "over";
}

/** The largest number a track has to show. */
export function trackPeak(...values: unknown[]): number {
	return Math.max(
		1,
		...values.filter(
			(value): value is number =>
				typeof value === "number" && Number.isFinite(value),
		),
	);
}

/** Leaves room to the right of the peak, so a limit can be raised by drag. */
export function fitTrackScale(peak: number): number {
	return niceCeiling(peak * 1.25);
}

export function trackScaleFits(peak: number, scale: number): boolean {
	return peak <= scale * 0.95 && peak >= scale * 0.2;
}

export function trackStep(scale: number): number {
	return Math.max(1, niceCeiling(scale / 200));
}

export function snapToTrack(
	value: number,
	scale: number,
	{ min = 0, max = Number.POSITIVE_INFINITY }: { min?: number; max?: number },
): number {
	const step = trackStep(scale);
	return Math.min(max, Math.max(min, Math.round(value / step) * step));
}
