import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";

import { StoryRouter } from "@/lib/storybook/story-router";
import { Button } from "@nanostackorg/design-system";

import { Page } from "./Page";

const meta = {
	title: "Common/Page",
	component: Page,
	tags: ["autodocs"],
	// A detail page derives its breadcrumb from the router location, so the
	// initial path is what each story is really exercising.
	decorators: [
		(Story, context) => (
			<StoryRouter
				initialPath={
					(context.parameters.initialPath as string | undefined) ??
					"/products/resources/roles/role_01"
				}
			>
				<Story />
			</StoryRouter>
		),
	],
	args: {
		title: "Support agent",
		description: "A role grants permissions on resources of this product.",
		children: <p>Table goes here.</p>,
	},
	parameters: {
		layout: "fullscreen",
	},
} satisfies Meta<typeof Page>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("heading", { name: "Support agent", level: 1 }),
		).toBeInTheDocument();
		await expect(canvas.getByTestId("page-root")).toHaveTextContent(
			"Table goes here.",
		);
	},
};

/**
 * A detail page shows the path back to the list it belongs to: the parent
 * link, then the current page as the last, non-navigable crumb.
 */
export const Breadcrumbs: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const nav = canvas.getByRole("navigation", { name: "Breadcrumb" });

		await expect(
			within(nav).getByRole("link", { name: "Roles" }),
		).toHaveAttribute("href", "/products/resources/roles");
		await expect(nav).toHaveTextContent("Support agent");

		const current = nav.querySelectorAll('[aria-current="page"]');
		await expect(current).toHaveLength(1);
		await expect(current[0]).toHaveTextContent("Support agent");
		await expect(current[0]).not.toHaveAttribute("href");
	},
};

/**
 * A record with a name passes its own trail; the page title stays the heading.
 */
export const ExplicitBreadcrumb: Story = {
	args: {
		breadcrumb: [
			{ label: "Roles", href: "/products/resources/roles" },
			{ label: "Support agent" },
		],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const nav = canvas.getByRole("navigation", { name: "Breadcrumb" });
		await expect(nav).toHaveTextContent("Roles");
		await expect(nav).toHaveTextContent("Support agent");
	},
};

/**
 * Top-level pages, the sidebar's and their tabs', show no breadcrumb.
 */
export const TopLevelPageHasNoBreadcrumb: Story = {
	parameters: { initialPath: "/products/resources/roles" },
	args: {
		title: "Roles",
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("heading", { name: "Roles", level: 1 }),
		).toBeInTheDocument();
		await expect(
			canvas.queryByRole("navigation", { name: "Breadcrumb" }),
		).not.toBeInTheDocument();
	},
};

export const WithActions: Story = {
	args: {
		actions: <Button>Create key</Button>,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("button", { name: "Create key" }),
		).toBeInTheDocument();
	},
};

export const WithPageInfo: Story = {
	args: {
		pageInfo: {
			title: "Keys are shown once",
			description: "Copy the secret before closing the dialog.",
		},
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText("Keys are shown once")).toBeInTheDocument();
	},
};

export const WithoutBreadcrumbs: Story = {
	args: {
		breadcrumb: false,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.queryByRole("navigation", { name: "Breadcrumb" }),
		).not.toBeInTheDocument();
	},
};

/**
 * `full` is the default and spans the region; the constrained variants are what
 * settings and detail routes use. Widths are a class concern, so the story is
 * here to be looked at rather than asserted.
 */
export const NarrowVariant: Story = {
	args: {
		variant: "narrow",
		title: "Rename product",
	},
};
