/**
 * Pinned to en-US rather than the viewer's locale: en-GB abbreviates a million
 * as a lowercase "m", which reads as milli- next to a raw count, and a
 * locale-dependent rendering also makes any assertion on these strings pass or
 * fail by machine.
 */
const compactNumber = new Intl.NumberFormat("en-US", {
	notation: "compact",
	maximumFractionDigits: 1,
});

const preciseNumber = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 2,
});

export function formatUsageNumber(value: number) {
	return Math.abs(value) >= 10_000
		? compactNumber.format(value)
		: preciseNumber.format(value);
}

export function formatExactNumber(value: number) {
	return preciseNumber.format(value);
}

/**
 * Rounds up to the next 1, 2 or 5 times a power of ten, so a chart's top tick
 * is a number a reader recognises rather than the raw headroom calculation.
 */
export function niceCeiling(value: number) {
	if (!Number.isFinite(value) || value <= 0) {
		return 1;
	}
	const magnitude = 10 ** Math.floor(Math.log10(value));
	const normalized = value / magnitude;
	const step =
		normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
	return step * magnitude;
}
