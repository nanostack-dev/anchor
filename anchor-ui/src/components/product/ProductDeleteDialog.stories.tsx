import type { ProductResponse } from "@/client";
import { StoryQuery } from "@/lib/storybook/story-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen } from "storybook/test";
import { ProductDeleteDialog } from "./ProductDeleteDialog";

const PRODUCT: ProductResponse = {
	id: "prd_2Nq8xKf3pLmR",
	tenant_id: "ten_2Nq8xKf3pLmR",
	name: "Echopoint",
	config: { protected: false, organization_api_keys: { prefix: "echopoint" } },
	created_at: "2026-08-01T09:00:00Z",
	updated_at: "2026-08-01T09:00:00Z",
};
const meta = {
	title: "Product/ProductDeleteDialog",
	component: ProductDeleteDialog,
	args: { product: PRODUCT, open: true, onOpenChange: fn() },
	decorators: [
		(Story) => (
			<StoryQuery>
				<Story />
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductDeleteDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {
	play: async () => {
		await expect(await screen.findByRole("alertdialog")).toBeVisible();
	},
};
