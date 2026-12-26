import { UsageGranularity } from "@/client";
import { DateTime } from "@/components/common/DateTime";
import {
	Alert,
	Box,
	Button,
	EmptyState,
	Inline,
	SegmentedControl,
	Skeleton,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import { ChartLineIcon as ChartSpline } from "@phosphor-icons/react";
import dayjs from "dayjs";
import {
	CartesianGrid,
	Line,
	LineChart,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import {
	formatExactNumber,
	formatUsageNumber,
	niceCeiling,
} from "./license-usage-status";

/**
 * Granularity is derived from the range rather than chosen, because the
 * cascade retains finer levels for less time: asking for minutes across ninety
 * days returns an empty series rather than a coarse one.
 */
export const usageRanges = [
	{ value: "24h", label: "24h", days: 1, granularity: UsageGranularity.MINUTE },
	{ value: "7d", label: "7 days", days: 7, granularity: UsageGranularity.HOUR },
	{
		value: "30d",
		label: "30 days",
		days: 30,
		granularity: UsageGranularity.DAY,
	},
	{
		value: "90d",
		label: "90 days",
		days: 90,
		granularity: UsageGranularity.DAY,
	},
] as const;

export type UsageRangeValue = (typeof usageRanges)[number]["value"];

const bucketNames: Record<UsageGranularity, string> = {
	[UsageGranularity.MINUTE]: "minute",
	[UsageGranularity.HOUR]: "hour",
	[UsageGranularity.DAY]: "day",
};

const bucketTickFormats: Record<UsageGranularity, string> = {
	[UsageGranularity.MINUTE]: "HH:mm",
	[UsageGranularity.HOUR]: "ddd HH:mm",
	[UsageGranularity.DAY]: "D MMM",
};

export interface UsageHistoryPoint {
	bucket: string;
	value: number;
}

export interface UsageHistoryChartViewProps {
	label: string;
	limit: number;
	/** Omit when nothing was ever reported. */
	lastReportedAt?: string;
	rangeValue: UsageRangeValue;
	onRangeChange: (range: UsageRangeValue) => void;
	points: UsageHistoryPoint[];
	isLoading?: boolean;
	errorMessage?: string | null;
	onRetry?: () => void;
}

export function UsageHistoryChartView({
	label,
	limit,
	lastReportedAt,
	rangeValue,
	onRangeChange,
	points,
	isLoading,
	errorMessage,
	onRetry,
}: UsageHistoryChartViewProps) {
	const range =
		usageRanges.find((candidate) => candidate.value === rangeValue) ??
		usageRanges[1];

	return (
		<Stack gap={3}>
			<Inline gap={2} justify="between">
				<Text size="sm" tone="muted">
					The last value reported each {bucketNames[range.granularity]}
					{lastReportedAt && (
						<>
							. Latest report <DateTime value={lastReportedAt} />
						</>
					)}
				</Text>
				<SegmentedControl
					size="sm"
					label="Time range"
					value={rangeValue}
					onValueChange={(next) => onRangeChange(next as UsageRangeValue)}
					items={usageRanges.map((option) => ({
						value: option.value,
						label: option.label,
						"aria-label": `Last ${option.label}`,
					}))}
				/>
			</Inline>

			{isLoading ? (
				<Skeleton shape="rect" height="xl" />
			) : errorMessage ? (
				<Alert
					tone="critical"
					title="Couldn’t load usage history"
					action={
						onRetry ? (
							<Button size="sm" onClick={onRetry}>
								Try again
							</Button>
						) : undefined
					}
				>
					{errorMessage}
				</Alert>
			) : points.length === 0 ? (
				<EmptyState
					icon={<ChartSpline />}
					size="sm"
					title="Nothing reported in this range"
					description="Try a longer range, or check that your product reports this limit’s usage."
				/>
			) : (
				<Box className="h-72 w-full text-xs [&_.recharts-cartesian-axis-tick_text]:fill-fg-muted [&_.recharts-cartesian-grid_line]:stroke-border-subtle [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-surface]:outline-hidden">
					<ResponsiveContainer initialDimension={{ width: 320, height: 200 }}>
						<LineChart
							data={points}
							margin={{ left: 4, right: 12, top: 8 }}
							aria-label={`${label} usage`}
						>
							<CartesianGrid vertical={false} />
							<XAxis
								dataKey="bucket"
								tickLine={false}
								axisLine={false}
								tickMargin={8}
								minTickGap={24}
								tickFormatter={(bucket: string) =>
									dayjs(bucket).format(bucketTickFormats[range.granularity])
								}
							/>
							<YAxis
								tickLine={false}
								axisLine={false}
								tickMargin={8}
								width={56}
								domain={[
									0,
									(dataMax: number) =>
										niceCeiling(Math.max(dataMax, limit) * 1.05),
								]}
								tickFormatter={(value: number) => formatUsageNumber(value)}
							/>
							<ReferenceLine
								y={limit}
								stroke="var(--ns-color-critical-solid)"
								strokeDasharray="4 4"
								label={{
									value: `Limit ${formatUsageNumber(limit)}`,
									position: "insideTopRight",
									fill: "var(--ns-color-critical-text)",
									fontSize: 11,
								}}
							/>
							<Tooltip
								content={({ active, payload }) => {
									if (!active || !payload?.length) return null;
									return (
										<div className="grid gap-1 rounded-lg border border-border-subtle bg-raised px-2.5 py-1.5 text-xs text-fg shadow-md">
											<div className="font-medium">
												{dayjs(payload[0]?.payload?.bucket).format(
													"D MMM YYYY HH:mm",
												)}
											</div>
											<div className="flex items-center justify-between gap-3">
												<span className="text-fg-muted">{label}</span>
												<span className="font-medium tabular-nums">
													{formatExactNumber(Number(payload[0]?.value))}
												</span>
											</div>
										</div>
									);
								}}
							/>
							<Line
								dataKey="value"
								type="monotone"
								stroke="var(--ns-color-data-1)"
								strokeWidth={2}
								dot={false}
								activeDot={{ r: 4 }}
								isAnimationActive={false}
							/>
						</LineChart>
					</ResponsiveContainer>
				</Box>
			)}
		</Stack>
	);
}
