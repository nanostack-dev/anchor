import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { expect, userEvent, within } from "storybook/test";
import { LicenseTemplateDatatable } from "./LicenseTemplateDatatable";
import { OrganizationLicenseDatatable } from "./OrganizationLicenseDatatable";

function Harness({ children }: { children: ReactNode }) {
	return (
		<StoryQuery>
			<StoryRouter>{children}</StoryRouter>
		</StoryQuery>
	);
}

const meta = {
	title: "License/LicenseSchemaRequired",
	component: Harness,
	parameters: { layout: "padded" },
	beforeEach: () => {
		let failed = false;
		return installFakeFetch(async (request) => {
			if (!new URL(request.url).pathname.endsWith("/licensing/schema"))
				return Response.json({ items: [], total: 0 });
			if (failed) return new Response(null, { status: 404 });
			failed = true;
			return new Response(null, { status: 503 });
		});
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The license schema did not load"),
		).toBeVisible();
		await expect(
			canvas.queryByText("No license schema declared yet"),
		).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(
			await canvas.findByText("No license schema declared yet"),
		).toBeVisible();
	},
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A schema that did not load is not a missing one; only a 404 says "none declared". */
export const Templates: Story = {
	args: { children: <LicenseTemplateDatatable productId="prd_story" /> },
};

export const OrganizationLicenses: Story = {
	args: { children: <OrganizationLicenseDatatable productId="prd_story" /> },
};
