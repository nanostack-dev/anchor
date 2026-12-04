import { type LicenseFieldUsageResponse, LicenseUsageStatus } from "@/client";
import { StatusBadge } from "@/components/common/StatusBadge";
import { cn } from "@/lib/utils";
import { Box, Card, Text } from "@nanostackorg/design-system";
import { SlidersHorizontalIcon as SlidersHorizontal } from "@phosphor-icons/react";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import type { CSSProperties } from "react";
import {
	formatExactNumber,
	formatUsageNumber,
	usageBarPercent,
	usageStatusLabel,
	usageStatusTone,
} from "./license-usage-status";

dayjs.extend(relativeTime);

export interface OrganizationLicenseLimitsProps {
	usage: Record<string, LicenseFieldUsageResponse>;
	adjustedFields?: readonly string[];
	selectedField: string | null;
	onSelectField: (field: string) => void;
}

const barToneClasses: Record<LicenseUsageStatus, string> = {
	[LicenseUsageStatus.WITHIN_LIMIT]: "bg-success-solid",
	[LicenseUsageStatus.AT_LIMIT]: "bg-warning-solid",
	[LicenseUsageStatus.EXCEEDED]: "bg-critical-solid",
	[LicenseUsageStatus.STALE]: "bg-fg-subtle",
};

export function OrganizationLicenseLimits({
	usage,
	adjustedFields = [],
	selectedField,
	onSelectField,
}: OrganizationLicenseLimitsProps) {
	const limits = Object.entries(usage).sort(([a], [b]) => a.localeCompare(b));

	if (limits.length === 0) {
		return (
			<Text tone="muted">
				This product&rsquo;s license schema declares no limit fields, so there
				is no usage to measure.
			</Text>
		);
	}

	return (
		<Card padding="none" aria-label="License limits">
			<Box
				as="ul"
				className="divide-y divide-border overflow-hidden rounded-lg"
			>
				{limits.map(([field, fieldUsage]) => {
					const isSelected = field === selectedField;
					const isCustomized = adjustedFields.includes(field);
					const hasUsage = typeof fieldUsage.usage === "number";
					const barPercent = hasUsage
						? usageBarPercent(fieldUsage.usage as number, fieldUsage.limit)
						: 0;

					return (
						<li key={field}>
							<button
								className={cn(
									"flex w-full flex-col gap-2 px-5 py-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus focus-visible:ring-inset",
									isSelected
										? "bg-selected"
										: isCustomized
											? "bg-subtle hover:bg-hover"
											: "hover:bg-hover",
								)}
								type="button"
								onClick={() => onSelectField(field)}
								aria-pressed={isSelected}
							>
								<Box className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
									<Box as="span" className="break-all font-mono text-sm">
										{field}
									</Box>
									<StatusBadge tone={usageStatusTone(fieldUsage.status)}>
										{usageStatusLabel(fieldUsage.status)}
									</StatusBadge>
								</Box>

								<Box className="flex flex-wrap items-baseline gap-1.5 tabular-nums">
									{hasUsage ? (
										<>
											<Text
												as="span"
												size="lg"
												weight="semibold"
												title={formatExactNumber(fieldUsage.usage as number)}
											>
												{formatUsageNumber(fieldUsage.usage as number)}
											</Text>
											<Text as="span" tone="muted">
												of {formatUsageNumber(fieldUsage.limit)}
											</Text>
										</>
									) : (
										<>
											<Text as="span" weight="medium">
												No usage reported
											</Text>
											<span aria-hidden className="text-fg-muted">
												·
											</span>
											<Text as="span" tone="muted">
												limit {formatUsageNumber(fieldUsage.limit)}
											</Text>
										</>
									)}
									{isCustomized && (
										<Box
											as="span"
											className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-fg"
										>
											<SlidersHorizontal
												aria-hidden
												className="size-3.5 shrink-0"
											/>
											Custom limit
										</Box>
									)}
								</Box>

								{hasUsage && (
									<Box
										className="h-1.5 w-full overflow-hidden rounded-full bg-border-strong"
										role="img"
										aria-label={`${formatExactNumber(fieldUsage.usage as number)} of ${formatExactNumber(fieldUsage.limit)} used`}
									>
										<Box
											className={cn(
												"h-full w-[var(--bar-width)] rounded-full transition-[width] duration-200",
												barToneClasses[fieldUsage.status],
											)}
											style={
												{ "--bar-width": `${barPercent}%` } as CSSProperties
											}
										/>
									</Box>
								)}

								{fieldUsage.last_reported_at && (
									<Text
										as="span"
										size="xs"
										tone="muted"
										title={dayjs(fieldUsage.last_reported_at).format(
											"D MMMM YYYY HH:mm",
										)}
									>
										Reported {dayjs(fieldUsage.last_reported_at).fromNow()}
									</Text>
								)}
							</button>
						</li>
					);
				})}
			</Box>
		</Card>
	);
}
