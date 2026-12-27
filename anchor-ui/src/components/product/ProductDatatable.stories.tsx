import type { ProductResponse } from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { searchAnswer } from "@/lib/storybook/search-answer";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { chooseTwo } from "@/lib/storybook/table-filter";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn, within } from "storybook/test";

import { ProductDatatable } from "./ProductDatatable";

const PRODUCTS = Array.from(
	{ length: 130 },
	(_, index): ProductResponse => ({
		id: `prd_${index + 1}`,
		tenant_id: "ten_2Nq8xKf3pLmR",
		name: `product-${String(index + 1).padStart(3, "0")}`,
		config: { protected: false, organization_api_keys: { prefix: "anchor" } },
		created_at: "2026-09-01T09:00:00Z",
		updated_at: "2026-09-01T09:00:00Z",
	}),
);

const meta = {
	title: "Product/ProductDatatable",
	component: ProductDatatable,
	parameters: { layout: "padded" },
	args: { createOpen: false, onCreateOpenChange: fn() },
	beforeEach: () =>
		installFakeFetch(async (request) =>
			searchAnswer(PRODUCTS, await request.json(), {
				text: (product) => [product.name, product.description],
				filters: { names: (product) => product.name },
			}),
		),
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
} satisfies Meta<typeof ProductDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Name filter keeps every name after a choice, so a person can choose a second one. */
export const ASecondName: Story = {
	play: async ({ canvasElement }) => {
		await within(canvasElement).findByText("130 total");
		await chooseTwo(canvasElement, "Name", {
			first: "product-002",
			neighbour: "product-003",
			typed: "PRODUCT-13",
			second: "product-130",
		});
	},
};
