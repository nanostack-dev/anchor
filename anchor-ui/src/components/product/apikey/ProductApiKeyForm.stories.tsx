import {
	type ProductApiKeyResponse,
	ProductApiKeyStatus,
	client,
} from "@/client";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { Button } from "@nanostackorg/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ProductApiKeyForm } from "./ProductApiKeyForm";

const updateRequest = fn();
let refusedReads: Response[] = [];

function EditTwice() {
	const [open, setOpen] = useState(true);
	return (
		<>
			<Button onClick={() => setOpen(!open)}>
				{open ? "Leave the form" : "Edit the key"}
			</Button>
			{open && (
				<ProductApiKeyForm
					productId="prd_story"
					productName="Acme"
					mode="edit"
					apiKeyId="pkey_story"
				/>
			)}
		</>
	);
}

const meta = {
	title: "Product/ProductApiKeyForm",
	component: EditTwice,
	parameters: { layout: "fullscreen" },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
	beforeEach: () => {
		updateRequest.mockClear();
		refusedReads = [];
		let apiKey: ProductApiKeyResponse = {
			id: "pkey_story",
			product_id: "prd_story",
			name: "billing-sync",
			description: "Syncs invoices",
			mutable: false,
			permissions: [],
			obfuscated_value: "ak_…9f",
			status: ProductApiKeyStatus.ACTIVE,
			created_at: "2026-10-03T12:00:00Z",
			updated_at: "2026-10-03T12:00:00Z",
		};
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				if (request.method === "PUT") {
					const body = await request.json();
					updateRequest(body);
					apiKey = { ...apiKey, ...body };
				}
				return refusedReads.shift() ?? Response.json(apiKey);
			},
		});
		return () => client.setConfig(previous);
	},
} satisfies Meta<typeof EditTwice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A cleared description is saved as empty, and the next edit starts from what was saved. */
export const SecondEditStartsFromTheSavedKey: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByRole("textbox", { name: "Name" });
		await userEvent.clear(name);
		await userEvent.type(name, "invoice-sync");
		await userEvent.clear(
			canvas.getByRole("textbox", { name: /^Description/ }),
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Update API key" }),
		);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenCalledWith({
				name: "invoice-sync",
				description: "",
			}),
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Leave the form" }),
		);
		await userEvent.click(canvas.getByRole("button", { name: "Edit the key" }));
		await expect(
			await canvas.findByRole("textbox", { name: "Name" }),
		).toHaveValue("invoice-sync");
		await expect(
			canvas.getByRole("textbox", { name: /^Description/ }),
		).toHaveValue("");
	},
};

/** A key that could not be read is not a missing one, and can be read again. */
export const FailedToLoad: Story = {
	beforeEach: () => {
		refusedReads = [new Response(null, { status: 500 })];
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The API key did not load"),
		).toBeVisible();
		await expect(canvas.queryByText("API key not found")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(
			await canvas.findByRole("textbox", { name: "Name" }),
		).toHaveValue("billing-sync");
	},
};

export const Missing: Story = {
	beforeEach: () => {
		refusedReads = [new Response(null, { status: 404 })];
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("API key not found")).toBeVisible();
		await expect(
			canvas.queryByRole("button", { name: "Try again" }),
		).toBeNull();
	},
};
