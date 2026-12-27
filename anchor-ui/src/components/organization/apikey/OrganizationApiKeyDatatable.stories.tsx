import {
	type OrganizationApiKeyResponse,
	OrganizationApiKeyStatus,
} from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { searchAnswer } from "@/lib/storybook/search-answer";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { chooseTwo } from "@/lib/storybook/table-filter";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { within } from "storybook/test";

import { OrganizationApiKeyDatatable } from "./OrganizationApiKeyDatatable";

const PRODUCT_ID = "prd_2Nq8xKf3pLmR";
const ORGANIZATION_ID = "org_2qL9aC3mE8xP1rT6vN4bK2sJ";
const STAMP = "2026-09-01T09:00:00Z";

const KEYS = Array.from(
	{ length: 130 },
	(_, index): OrganizationApiKeyResponse => ({
		id: `oak_${index + 1}`,
		organization_id: ORGANIZATION_ID,
		name: `key-${String(index + 1).padStart(3, "0")}`,
		obfuscated_value: "anchor_****",
		permissions: [],
		status: OrganizationApiKeyStatus.ACTIVE,
		created_at: STAMP,
		updated_at: STAMP,
	}),
);

const meta = {
	title: "Organization/OrganizationApiKeyDatatable",
	component: OrganizationApiKeyDatatable,
	parameters: { layout: "padded" },
	args: { organizationId: ORGANIZATION_ID },
	beforeEach: () =>
		installFakeFetch(async (request) => {
			if (new URL(request.url).pathname === "/v1/products/search")
				return Response.json({
					items: [
						{
							id: PRODUCT_ID,
							tenant_id: "ten_2Nq8xKf3pLmR",
							name: "Lumen Docs",
							created_at: STAMP,
							updated_at: STAMP,
						},
					],
					total: 1,
					count: 1,
				});
			return searchAnswer(KEYS, await request.json(), {
				text: (key) => [key.name, key.description],
				filters: { names: (key) => key.name, status: (key) => key.status },
			});
		}),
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
} satisfies Meta<typeof OrganizationApiKeyDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Name filter keeps every name after a choice, so a person can choose a second one. */
export const ASecondName: Story = {
	play: async ({ canvasElement }) => {
		await within(canvasElement).findByText("130 total");
		await chooseTwo(canvasElement, "Name", {
			first: "key-002",
			neighbour: "key-003",
			typed: "KEY-13",
			second: "key-130",
		});
	},
};
