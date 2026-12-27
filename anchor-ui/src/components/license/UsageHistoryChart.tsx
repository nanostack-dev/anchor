import {
	type UsageSeriesPointResponse,
	getOrganizationUsageSeries,
} from "@/client";
import { getOrganizationUsageSeriesQueryKey } from "@/client/@tanstack/react-query.gen";
import { getApiErrorMessage } from "@/lib/api-error";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useMemo, useState } from "react";
import {
	UsageHistoryChartView,
	type UsageRangeValue,
	usageRanges,
} from "./UsageHistoryChartView";

export interface UsageHistoryChartProps {
	productId: string;
	organizationId: string;
	field: string;
	label: string;
	limit: number;
	lastReportedAt?: string;
}

export function UsageHistoryChart({
	productId,
	organizationId,
	field,
	label,
	limit,
	lastReportedAt,
}: UsageHistoryChartProps) {
	const [rangeValue, setRangeValue] = useState<UsageRangeValue>("7d");
	const range =
		usageRanges.find((candidate) => candidate.value === rangeValue) ??
		usageRanges[1];

	const from = useMemo(
		() => dayjs().subtract(range.days, "day").toISOString(),
		[range.days],
	);

	const series = {
		path: { product_id: productId, organization_id: organizationId },
		query: { key: field, granularity: range.granularity, from, limit: 1000 },
	};
	const seriesQuery = useQuery({
		queryKey: getOrganizationUsageSeriesQueryKey(series),
		// The oldest points come first, so the newest are on the last page.
		queryFn: async ({ signal }) => {
			const items: UsageSeriesPointResponse[] = [];
			let hasMore = true;
			while (hasMore) {
				const { data } = await getOrganizationUsageSeries({
					path: series.path,
					query: { ...series.query, offset: items.length },
					signal,
					throwOnError: true,
				});
				items.push(...data.items);
				hasMore = data.items.length > 0 && items.length < data.total;
			}
			return items;
		},
		retry: false,
	});

	const points = useMemo(
		() =>
			(seriesQuery.data ?? []).map((point) => ({
				bucket: point.bucket,
				value: point.value,
			})),
		[seriesQuery.data],
	);

	return (
		<UsageHistoryChartView
			label={label}
			limit={limit}
			lastReportedAt={lastReportedAt}
			rangeValue={rangeValue}
			onRangeChange={setRangeValue}
			points={points}
			isLoading={seriesQuery.isLoading}
			errorMessage={
				seriesQuery.error
					? (getApiErrorMessage(seriesQuery.error) ??
						"The series could not be read. Try again, or pick a shorter range.")
					: null
			}
			onRetry={() => void seriesQuery.refetch()}
		/>
	);
}
