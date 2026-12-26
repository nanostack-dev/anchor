import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import DashboardPage from "./Dashboard";

const PRODUCT = {
	id: "prd_story",
	name: "Acme",
	created_at: "2026-10-03T12:00:00Z",
};

const meta = {
	title: "Layout/Dashboard",
	component: DashboardPage,
	parameters: { layout: "fullscreen", failing: [] as string[] },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<ProductProvider>
						<Story />
					</ProductProvider>
				</StoryRouter>
			</StoryQuery>
		),
	],
	beforeEach: ({ parameters }) => {
		const failOnce = new Map<string, number>();
		return installFakeFetch(async (request) => {
			const { pathname } = new URL(request.url);
			if (pathname === "/v1/me")
				return Response.json({ id: "puser_story", email: "ada@example.com" });
			const body = await request.json();
			const call = `${pathname} ${JSON.stringify(body)}`;
			const failures = failOnce.get(call) ?? 0;
			if (
				parameters.failing.some((end: string) => pathname.endsWith(end)) &&
				failures === 0
			) {
				failOnce.set(call, 1);
				return new Response(null, { status: 503 });
			}
			if (pathname === "/v1/products/search")
				return Response.json({ items: [PRODUCT], total: 1204 });
			return Response.json({ items: [], total: 0 });
		});
	},
} satisfies Meta<typeof DashboardPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A count of zero is a number. */
export const Loaded: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitFor(() =>
			expect(
				canvas.getByRole("link", { name: "Organizations: view all" }),
			).toHaveTextContent("Organizations0"),
		);
		await expect(
			canvas.getByRole("link", { name: "Products: view all" }),
		).toHaveTextContent("1,204");
		await expect(
			canvas.queryByText("Part of the Dashboard did not load"),
		).toBeNull();
	},
};

/** A number or a list that failed is not shown as zero or empty, and can be loaded again. */
export const PartsFailedToLoad: Story = {
	parameters: { failing: ["/organizations/search", "/platform-users/search"] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("Part of the Dashboard did not load");
		const organizations = await canvas.findByRole("link", {
			name: "Organizations: view all",
		});
		await waitFor(() =>
			expect(organizations).toHaveTextContent("Organizations–Did not load"),
		);
		await expect(
			await canvas.findByText("The platform users did not load"),
		).toBeVisible();
		await expect(canvas.queryByText("No platform users yet.")).toBeNull();

		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await waitFor(() =>
			expect(
				canvas.getByRole("link", { name: "Organizations: view all" }),
			).toHaveTextContent("Organizations0"),
		);
		await expect(
			await canvas.findByText("No platform users yet."),
		).toBeVisible();
		await expect(
			canvas.queryByText("Part of the Dashboard did not load"),
		).toBeNull();
	},
};

/** Products that did not load are not the same as no selected product. */
export const ProductsFailedToLoad: Story = {
	parameters: { failing: ["/products/search"] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitFor(() =>
			expect(canvas.getAllByText("The products did not load")).toHaveLength(2),
		);
		await expect(canvas.queryByText("No product selected")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(
			await canvas.findByText("Current product · Acme"),
		).toBeVisible();
	},
};
