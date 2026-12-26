import type { ProductResponse } from "@/client";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { ROUTE_PATHS } from "@/routes/routePaths";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import ProductEditPage from "./product-edit";

const PRODUCT: ProductResponse = {
	id: "prd_story",
	tenant_id: "tenant_story",
	name: "Lumen Docs",
	config: { protected: false, organization_api_keys: { prefix: "lumen" } },
	created_at: "2026-11-30T04:31:00Z",
	updated_at: "2026-11-30T04:31:00Z",
};

let answers: Response[] = [];

const meta = {
	title: "Product/ProductEditPage",
	component: ProductEditPage,
	parameters: { layout: "fullscreen" },
	beforeEach: () =>
		installFakeFetch(
			async () => answers.shift() ?? Response.json(PRODUCT, { status: 200 }),
		),
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter
					routePath={ROUTE_PATHS.PRODUCT_EDIT}
					initialPath="/products/prd_story/edit"
				>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductEditPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The address names a product that is not there. */
export const Missing: Story = {
	beforeEach: () => {
		answers = [new Response(null, { status: 404 })];
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("Product not found")).toBeVisible();
		await expect(
			canvas.getByRole("link", { name: "All products" }),
		).toHaveAttribute("href", "/products");
	},
};

/** The API refuses an address that cannot be a product ID, which is the same to the person. */
export const MalformedId: Story = {
	...Missing,
	beforeEach: () => {
		answers = [new Response(null, { status: 400 })];
	},
};

/** A product that could not be read is not a missing one, and can be read again. */
export const FailedToLoad: Story = {
	beforeEach: () => {
		answers = Array.from(
			{ length: 4 },
			() => new Response(null, { status: 503 }),
		);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The product did not load", undefined, {
				timeout: 10_000,
			}),
		).toBeVisible();
		await expect(canvas.queryByText("Product not found")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(await canvas.findByLabelText("Product name")).toHaveValue(
			"Lumen Docs",
		);
	},
};
