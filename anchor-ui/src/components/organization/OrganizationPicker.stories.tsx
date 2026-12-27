import {
	OrganizationStatus,
	type ProductOrganizationResponse,
	type ProductOrganizationSearchRequest,
} from "@/client";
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

const chosen: ProductOrganizationResponse = {
	id: "Organization 0001",
	product_id: "prd_story",
	name: "Organization 0001",
	status: OrganizationStatus.ORGANIZATION_STATUS_ACTIVE,
	suspension: null,
	created_at: "2026-10-03T12:00:00Z",
	updated_at: "2026-10-03T12:00:00Z",
};
const searches = fn();
let answerSearch = Promise.resolve();

function manyOrganizations() {
	searches.mockClear();
	answerSearch = Promise.resolve();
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
		await answerSearch;
		return Response.json({
			items: names
				.filter((name) => name.includes(term))
				.slice(0, body.pagination?.limit)
				.map((name) => ({ id: name, name })),
		});
	});
}

/** A product can have thousands of organizations: typing finds the ones past the first page. */
export const FindsAnOrganizationPastTheFirstPage: Story = {
	beforeEach: manyOrganizations,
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

/**
 * The open list has the name of its field. axe cannot say so: it skips a list
 * that a combobox controls, and sees this one only while it closes.
 */
export const TheListHasAName: Story = {
	beforeEach: manyOrganizations,
	play: async ({ canvasElement }) => {
		const input = await within(canvasElement).findByRole("combobox", {
			name: "Organization",
		});
		await userEvent.click(input);
		const list = await screen.findByRole("listbox");
		await expect(list).toHaveAccessibleName("Organization");
		await userEvent.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
		await userEvent.click(input);
		await expect(await screen.findByRole("listbox")).toHaveAccessibleName(
			"Organization",
		);
	},
};

/** Until a search has answered, nothing says that no organization matches. */
export const ASlowSearchClaimsNothing: Story = {
	beforeEach: manyOrganizations,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const input = await canvas.findByRole("combobox", { name: "Organization" });
		await userEvent.click(input);
		await userEvent.type(input, "Nobody");
		await screen.findByText("No organization matches.");
		let answer = () => {};
		answerSearch = new Promise((resolve) => {
			answer = resolve;
		});
		await userEvent.clear(input);
		await userEvent.type(input, "1187");
		await waitFor(() =>
			expect(searches).toHaveBeenLastCalledWith(
				expect.objectContaining({ full_text_search: "1187" }),
			),
		);
		await expect(await screen.findByText("Searching…")).toBeInTheDocument();
		await expect(screen.queryByText("No organization matches.")).toBeNull();
		answer();
		await screen.findByRole("option", { name: "Organization 1187" });
	},
};

/** A search that is given up keeps the choice, and the list opens on all organizations again. */
export const AnAbandonedSearchKeepsTheChoice: Story = {
	args: { value: chosen },
	beforeEach: manyOrganizations,
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);
		const input = await canvas.findByRole("combobox", { name: "Organization" });
		await userEvent.click(input);
		await userEvent.type(input, " 1187");
		await expect(
			await screen.findByText("No organization matches."),
		).toBeInTheDocument();
		await userEvent.keyboard("{Escape}");
		await waitFor(() => expect(input).toHaveValue(chosen.name));
		await expect(args.onValueChange).not.toHaveBeenCalled();
		await userEvent.click(input);
		await expect(
			await screen.findByRole("option", { name: "Organization 0002" }),
		).toBeInTheDocument();
	},
};
