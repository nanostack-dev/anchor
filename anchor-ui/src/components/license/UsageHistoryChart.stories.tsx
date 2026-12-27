import { client } from "@/client/client.gen";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";
import { UsageHistoryChart } from "./UsageHistoryChart";

const MINUTES_IN_A_DAY = 24 * 60;

/** One report a minute for a day, each worth one more than the one before. */
const everyMinute = Array.from({ length: MINUTES_IN_A_DAY }, (_, index) => ({
	bucket: new Date(
		Date.now() - (MINUTES_IN_A_DAY - 1 - index) * 60_000,
	).toISOString(),
	value: index + 1,
}));

function ChartHarness() {
	const [queryClient] = useState(() => new QueryClient());
	return (
		<QueryClientProvider client={queryClient}>
			<div style={{ width: 720, height: 460 }}>
				<UsageHistoryChart
					productId="prd_test"
					organizationId="org_test"
					field="max_api_calls"
					label="API calls"
					limit={2000}
				/>
			</div>
		</QueryClientProvider>
	);
}

const meta = {
	title: "License/UsageHistoryChart",
	component: ChartHarness,
	parameters: { layout: "padded" },
	beforeEach: () => {
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				const query = new URL(request.url).searchParams;
				const offset = Number(query.get("offset") ?? 0);
				const items = everyMinute.slice(
					offset,
					offset + Number(query.get("limit")),
				);
				return Response.json({
					items,
					count: items.length,
					total: everyMinute.length,
				});
			},
		});
		return () => client.setConfig(previous);
	},
} satisfies Meta<typeof ChartHarness>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A day has more minutes than one answer holds, and the newest come last. */
export const AReportEveryMinute: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Last 24h" }));
		const chart = await canvas.findByRole("application", {
			name: "API calls usage",
		});
		await waitFor(async () => {
			const { right, top, height } = chart.getBoundingClientRect();
			await fireEvent.mouseMove(chart, {
				clientX: right - 12,
				clientY: top + height / 2,
			});
			await expect(canvas.getByText("1,440")).toBeVisible();
		});
	},
};
