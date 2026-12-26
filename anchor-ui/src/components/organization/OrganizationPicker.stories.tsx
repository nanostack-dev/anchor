import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { OrganizationPicker } from "./OrganizationPicker";

const meta = {
	title: "Organization/OrganizationPicker",
	component: OrganizationPicker,
	args: { value: "", onValueChange: fn() },
	decorators: [
		(Story) => (
			<StoryQuery>
				<ProductProvider>
					<Story />
				</ProductProvider>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof OrganizationPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Organizations that did not load are not the same as none. */
export const FailedToLoad: Story = {
	beforeEach: () => {
		let failed = false;
		return installFakeFetch(async (request) => {
			if (new URL(request.url).pathname === "/v1/products/search")
				return Response.json({ items: [{ id: "prd_story", name: "Acme" }] });
			if (failed) return Response.json({ items: [] });
			failed = true;
			return new Response(null, { status: 503 });
		});
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The organizations did not load"),
		).toBeVisible();
		await expect(canvas.queryByText("No organizations found")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(
			await canvas.findByText("No organizations found"),
		).toBeVisible();
	},
};
