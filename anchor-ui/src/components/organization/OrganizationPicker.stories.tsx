import type { ProductOrganizationSearchRequest } from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";
import { OrganizationPicker } from "./OrganizationPicker";

const meta = {
	title: "Organization/OrganizationPicker",
	component: OrganizationPicker,
	args: { value: null, onValueChange: fn() },
	render: function Render({ value, onValueChange }) {
		const [organization, setOrganization] = useState(value);
		return (
			<OrganizationPicker
				value={organization}
				onValueChange={(next) => {
					setOrganization(next);
					onValueChange(next);
				}}
			/>
		);
	},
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

const NO_ORGANIZATIONS = /This product has no organizations yet/;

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
			await canvas.findByText("The organizations did not load."),
		).toBeVisible();
		await userEvent.click(
			canvas.getByRole("combobox", { name: "Organization" }),
		);
		await expect(await screen.findByRole("listbox")).toBeInTheDocument();
		await expect(screen.queryByText(NO_ORGANIZATIONS)).toBeNull();
		await userEvent.keyboard("{Escape}");
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(await canvas.findByText(NO_ORGANIZATIONS)).toBeVisible();
	},
};

const searches = fn();

/** A product can have thousands of organizations: typing finds the ones past the first page. */
export const FindsAnOrganizationPastTheFirstPage: Story = {
	beforeEach: () => {
		searches.mockClear();
		const names = Array.from(
			{ length: 1200 },
			(_, index) => `Organization ${String(index + 1).padStart(4, "0")}`,
		);
		return installFakeFetch(async (request) => {
			if (new URL(request.url).pathname === "/v1/products/search")
				return Response.json({ items: [{ id: "prd_story", name: "Acme" }] });
			const body: ProductOrganizationSearchRequest = await request.json();
			searches(body);
			const term = body.full_text_search ?? "";
			return Response.json({
				items: names
					.filter((name) => name.includes(term))
					.slice(0, body.pagination?.limit)
					.map((name) => ({ id: name, name })),
			});
		});
	},
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);
		const input = await canvas.findByRole("combobox", { name: "Organization" });
		await waitFor(() => expect(searches).toHaveBeenCalled());
		await userEvent.click(input);
		await userEvent.type(input, "1187");
		await userEvent.click(
			await screen.findByRole("option", { name: "Organization 1187" }),
		);
		await expect(args.onValueChange).toHaveBeenLastCalledWith(
			expect.objectContaining({ id: "Organization 1187" }),
		);
		await expect(input).toHaveValue("Organization 1187");
		await expect(searches.mock.calls.length).toBeLessThan(5);
	},
};
