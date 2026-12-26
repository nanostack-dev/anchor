import type { EmailTemplateResponse, ProductResponse } from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";

import { EmailTemplatesDatatable } from "./EmailTemplatesDatatable";

const PRODUCT_ID = "prd_story";
const STAMP = "2026-11-30T04:31:00Z";

const PRODUCT: ProductResponse = {
	id: PRODUCT_ID,
	tenant_id: "tenant_story",
	name: "Lumen Docs",
	config: { protected: false, organization_api_keys: { prefix: "lumen" } },
	created_at: STAMP,
	updated_at: STAMP,
};

function template(
	id: string,
	slug: string,
	name: string,
	isActive: boolean,
): EmailTemplateResponse {
	return {
		id,
		product_id: PRODUCT_ID,
		slug,
		name,
		is_active: isActive,
		published_version_id: isActive ? "emv_story" : undefined,
		created_at: STAMP,
		updated_at: STAMP,
	};
}

const TEMPLATES = [
	template("emt_1", "welcome", "Welcome email", true),
	template(
		"emt_2",
		"organization-invitation-reminder-second-notice",
		"Reminder: your invitation to join the organization expires in two days",
		false,
	),
];

const deletions = fn();

const meta = {
	title: "Email/EmailTemplatesDatatable",
	component: EmailTemplatesDatatable,
	parameters: { layout: "padded" },
	beforeEach: () => {
		localStorage.removeItem("selectedProductId");
		deletions.mockClear();
		return installFakeFetch(async (request) => {
			const path = new URL(request.url).pathname;
			if (path === "/v1/products/search")
				return Response.json({ items: [PRODUCT], total: 1, count: 1 });
			if (request.method === "DELETE") {
				deletions();
				return Response.json(
					{
						errors: [
							{ code: "CONFLICT", message: "The template is still in use." },
						],
					},
					{ status: 409 },
				);
			}
			return Response.json({
				items: TEMPLATES,
				total: TEMPLATES.length,
				count: TEMPLATES.length,
			});
		});
	},
	decorators: [
		(Story) => (
			<StoryRouter>
				<StoryQuery>
					<ProductProvider>
						<Story />
					</ProductProvider>
				</StoryQuery>
			</StoryRouter>
		),
	],
} satisfies Meta<typeof EmailTemplatesDatatable>;

export default meta;

type Story = StoryObj<typeof meta>;

async function askToDelete(canvasElement: HTMLElement) {
	const row = await within(canvasElement).findByRole(
		"row",
		{ name: /Welcome email/ },
		{ timeout: 5000 },
	);
	await userEvent.click(within(row).getByRole("button", { name: /actions/i }));
	await userEvent.click(
		await screen.findByRole("menuitem", { name: "Delete template" }),
	);
	return within(
		await screen.findByRole("alertdialog", { name: "Delete Welcome email?" }),
	);
}

/** One wrong click deletes nothing: the row menu asks first. */
export const DeleteAsksFirst: Story = {
	play: async ({ canvasElement }) => {
		const dialog = await askToDelete(canvasElement);
		await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await expect(deletions).not.toHaveBeenCalled();
		await expect(
			within(canvasElement).getByText("Welcome email"),
		).toBeVisible();
	},
};

/** A template that could not be deleted stays in the list, and the admin is told why. */
export const FailedDeleteIsReported: Story = {
	play: async ({ canvasElement }) => {
		const dialog = await askToDelete(canvasElement);
		await userEvent.click(
			dialog.getByRole("button", { name: "Delete template" }),
		);
		await expect(
			await dialog.findByText("The template is still in use."),
		).toBeVisible();
		await expect(deletions).toHaveBeenCalledOnce();
		await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await expect(
			within(canvasElement).getByText("Welcome email"),
		).toBeVisible();
	},
};
