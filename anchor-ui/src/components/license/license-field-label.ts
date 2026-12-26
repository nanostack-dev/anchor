const acronyms: Record<string, string> = {
	ai: "AI",
	api: "API",
	csv: "CSV",
	http: "HTTP",
	id: "ID",
	ids: "IDs",
	ip: "IP",
	json: "JSON",
	mcp: "MCP",
	rbac: "RBAC",
	saml: "SAML",
	scim: "SCIM",
	sla: "SLA",
	sms: "SMS",
	sso: "SSO",
	url: "URL",
	urls: "URLs",
};

const units: Record<string, string> = {
	ms: "ms",
	seconds: "s",
	minutes: "min",
	hours: "h",
	days: "days",
	kib: "KiB",
	mib: "MiB",
	gib: "GiB",
	kb: "KB",
	mb: "MB",
	gb: "GB",
};

function humanise(words: string[]): string {
	const text = words
		.map((word) => acronyms[word.toLowerCase()] ?? word)
		.join(" ");
	return text.charAt(0).toUpperCase() + text.slice(1);
}

function wordsOf(name: string): string[] {
	return name.split(/[_\-.\s]+/).filter(Boolean);
}

/** The unit a field name ends on: `run_timeout_seconds` is in `s`. */
export function licenseFieldUnit(name: string): string | undefined {
	const words = wordsOf(name);
	return words.length > 1
		? units[words[words.length - 1].toLowerCase()]
		: undefined;
}

/** A schema field name as a person says it: `max_flows` is "Flows". */
export function licenseFieldLabel(name: string): string {
	let words = wordsOf(name);
	if (words.length > 1 && words[0].toLowerCase() === "max") {
		words = words.slice(1);
	}
	if (words.length > 1 && licenseFieldUnit(name)) words = words.slice(0, -1);
	return humanise(words) || name;
}

/**
 * Labels for a whole schema. Two fields that would share a short label, such
 * as `flows` and `max_flows`, both keep their full name.
 */
export function licenseFieldLabels(names: string[]): Map<string, string> {
	const counts = new Map<string, number>();
	for (const name of names) {
		const label = licenseFieldLabel(name);
		counts.set(label, (counts.get(label) ?? 0) + 1);
	}
	return new Map(
		names.map((name) => {
			const label = licenseFieldLabel(name);
			return [
				name,
				(counts.get(label) ?? 0) > 1 ? humanise(wordsOf(name)) : label,
			];
		}),
	);
}

const numberFormat = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 20,
});

export function formatLicenseNumber(value: number): string {
	return numberFormat.format(value);
}

export function formatLicenseValue(name: string, value: unknown): string {
	if (value === null || value === undefined || value === "") return "—";
	if (typeof value === "boolean") return value ? "On" : "Off";
	if (typeof value === "number") {
		const unit = licenseFieldUnit(name);
		const text = formatLicenseNumber(value);
		return unit ? `${text} ${unit}` : text;
	}
	return typeof value === "string" ? value : JSON.stringify(value);
}
