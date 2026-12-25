import { client } from "@/client";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { ROUTE_PATHS } from "@/routes/routePaths";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { AuthenticatedLayout } from "./AuthenticatedLayout";

const meta = {
	title: "Layout/AuthenticatedLayout",
	component: AuthenticatedLayout,
	parameters: { layout: "fullscreen" },
	args: { children: <p>Roles of the product</p> },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter initialPath={ROUTE_PATHS.PRODUCT_ROLES}>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
	beforeEach: () => {
		let productsFail = true;
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				if (new URL(request.url).pathname === "/v1/me")
					return Response.json({ id: "puser_story", email: "ada@example.com" });
				if (productsFail) {
					productsFail = false;
					return Response.json(
						{
							errors: [
								{ code: "INTERNAL_ERROR", message: "Products unavailable" },
							],
						},
						{ status: 503 },
					);
				}
				return Response.json({
					items: [{ id: "prd_story", name: "Acme" }],
					total: 1,
				});
			},
		});
		return () => client.setConfig(previous);
	},
} satisfies Meta<typeof AuthenticatedLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Products that could not be read are not the same as having none. */
export const ProductsFailedToLoad: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("Couldn’t load your products"),
		).toBeVisible();
		await expect(canvas.getByText("Products unavailable")).toBeVisible();
		await expect(
			canvas.queryByText("Create your first product"),
		).not.toBeInTheDocument();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(await canvas.findByText("Roles of the product")).toBeVisible();
	},
};
