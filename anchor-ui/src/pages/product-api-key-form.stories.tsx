import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import ProductApiKeyFormPage from "./product-api-key-form";

const KEYS: Record<string, string> = {
	pkey_billing: "billing-sync",
	pkey_search: "search-sync",
};

function TwoKeys() {
	const [apiKeyId, setApiKeyId] = useState("pkey_billing");
	return (
		<>
			{Object.entries(KEYS).map(([id, name]) => (
				<button key={id} type="button" onClick={() => setApiKeyId(id)}>
					Go to {name}
				</button>
			))}
			<ProductApiKeyFormPage mode="edit" apiKeyId={apiKeyId} />
		</>
	);
}

const meta = {
	title: "Product/ProductApiKeyFormPage",
	component: TwoKeys,
	parameters: { layout: "fullscreen" },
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
	beforeEach: () =>
		installFakeFetch(async (request) => {
			const { pathname } = new URL(request.url);
			if (pathname.endsWith("/products/search"))
				return Response.json({
					items: [{ id: "prd_story", name: "Acme" }],
					total: 1,
				});
			const id = pathname.split("/").at(-1) ?? "";
			return Response.json({
				id,
				product_id: "prd_story",
				name: KEYS[id],
				mutable: false,
				permissions: [],
			});
		}),
} satisfies Meta<typeof TwoKeys>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The browser's Back button leads from one key straight to another. */
export const AnEditStaysWithItsKey: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(
			await canvas.findByRole("textbox", { name: "Name" }),
			" edited",
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Go to search-sync" }),
		);
		await waitFor(() =>
			expect(canvas.getByRole("textbox", { name: "Name" })).toHaveValue(
				"search-sync",
			),
		);
	},
};
