import type * as React from "react";

import { Badge, Text } from "@nanostackorg/design-system";

/**
 * Semantic status tones. Use these instead of hard-coded palette classes
 * (`bg-green-100 text-green-800`, etc.) so statuses follow the Nanostack
 * theme tokens and stay consistent across every table and detail surface.
 */
export type StatusTone =
	| "success"
	| "warning"
	| "destructive"
	| "info"
	| "neutral";

const badgeTone = {
	success: "success",
	warning: "warning",
	destructive: "critical",
	info: "info",
	neutral: "neutral",
} as const;

/**
 * Best-effort mapping from a raw status string to a semantic tone. Callers with
 * a known enum should pass an explicit `tone` instead of relying on this.
 */
export function inferStatusTone(status: string): StatusTone {
	const normalized = status.trim().toUpperCase();
	switch (normalized) {
		case "ACTIVE":
		case "ACTIVE_PLAN":
		case "ENABLED":
		case "HEALTHY":
		case "SENT":
		case "DELIVERED":
		case "PUBLISHED":
		case "CONNECTED":
		case "SUCCESS":
		case "SUCCEEDED":
		case "COMPLETED":
		case "TRUE":
			return "success";
		case "INVITED":
		case "PENDING":
		case "ROTATED":
		case "QUEUED":
		case "SENDING":
		case "SUPPRESSED":
		case "DRAFT":
		case "WARNING":
			return "warning";
		case "SUSPENDED":
		case "FAILED":
		case "REVOKED":
		case "DISABLED":
		case "ERROR":
		case "BOUNCED":
			return "destructive";
		case "INACTIVE":
		case "NONE":
		case "UNKNOWN":
		case "FALSE":
			return "neutral";
		default:
			return "info";
	}
}

export type StatusBadgeProps = Omit<
	React.ComponentProps<typeof Badge>,
	"variant" | "tone"
> & {
	/** Explicit semantic tone. Falls back to inference from the label text. */
	tone?: StatusTone;
};

/**
 * Renders a status. The normal state (`success`) reads as plain text; only an
 * exceptional or changing state gets a `Badge`. Pass an explicit `tone` for
 * known enums; otherwise the tone is inferred from the child text.
 */
export function StatusBadge({ tone, children, ...props }: StatusBadgeProps) {
	const resolvedTone =
		tone ?? (typeof children === "string" ? inferStatusTone(children) : "info");
	const label = typeof children === "string" ? statusLabel(children) : children;
	if (resolvedTone === "success") {
		return (
			<Text as="span" size="sm">
				{label}
			</Text>
		);
	}
	return (
		<Badge tone={badgeTone[resolvedTone]} {...props}>
			{label}
		</Badge>
	);
}

/** Shows a raw enum value ("ACTIVE_PLAN", "suspended") in sentence case ("Active plan"). */
export function statusLabel(status: string): string {
	if (!/^[A-Z0-9_]+$/.test(status) && !/^[a-z0-9_]+$/.test(status)) {
		return status;
	}
	const words = status.toLowerCase().replaceAll("_", " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}
