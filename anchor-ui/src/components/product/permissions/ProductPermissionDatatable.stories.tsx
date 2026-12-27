import type { ProductPermissionResponse } from "@/client";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { searchAnswer } from "@/lib/storybook/search-answer";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { chooseTwo } from "@/lib/storybook/table-filter";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { within } from "storybook/test";

import { ProductPermissionDatatable } from "./ProductPermissionDatatable";

const PERMISSIONS = Array.from(
	{ length: 130 },
	(_, index): ProductPermissionResponse => ({
		product_id: "prd_2Nq8xKf3pLmR",
		name: `product:report-${String(index + 1).padStart(3, "0")}:read`,
		description: "Read one report of the product.",
		created_at: "2026-09-01T09:00:00Z",
		updated_at: "2026-09-01T09:00:00Z",
	}),
);

const meta = {
	title: "Product/ProductPermissionDatatable",
	component: ProductPermissionDatatable,
	parameters: { layout: "padded" },
	args: { productId: "prd_2Nq8xKf3pLmR" },
	beforeEach: () =>
		installFakeFetch(async (request) =>
			searchAnswer(PERMISSIONS, await request.json(), {
				text: (permission) => [permission.name, permission.description],
				filters: { names: (permission) => permission.name },
			}),
		),
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductPermissionDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Name filter keeps every name after a choice, so a person can choose a second one. */
export const ASecondName: Story = {
	play: async ({ canvasElement }) => {
		await within(canvasElement).findByText("130 total");
		await chooseTwo(canvasElement, "Name", {
			first: "product:report-002:read",
			neighbour: "product:report-003:read",
			typed: "REPORT-13",
			second: "product:report-130:read",
		});
	},
};
