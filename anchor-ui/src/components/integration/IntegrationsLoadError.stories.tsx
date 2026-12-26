import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { ROUTE_PATHS } from "@/routes/routePaths";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { expect, userEvent, within } from "storybook/test";
import ClerkIntegrationPage from "./ClerkIntegration";
import PlatformIntegrationsPage from "./IntegrationCatalog";
import SmtpIntegrationPage from "./SmtpIntegration";

function IntegrationRoute({
	path,
	children,
}: { path: string; children: ReactNode }) {
	return (
		<StoryQuery>
			<StoryRouter
				routePath={path}
				initialPath={path.replace("$productId", "prd_story")}
			>
				<ProductProvider>{children}</ProductProvider>
			</StoryRouter>
		</StoryQuery>
	);
}

const meta = {
	title: "Integration/IntegrationsLoadError",
	component: IntegrationRoute,
	parameters: { layout: "fullscreen" },
	beforeEach: () => {
		let failed = false;
		return installFakeFetch(async (request) => {
			if (new URL(request.url).pathname.endsWith("/products/search"))
				return Response.json({
					items: [{ id: "prd_story", name: "Acme" }],
					total: 1,
				});
			if (!failed) {
				failed = true;
				return new Response(null, { status: 503 });
			}
			return Response.json({ items: [], count: 0 });
		});
	},
} satisfies Meta<typeof IntegrationRoute>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing offers to set up an integration that may exist, until the list has loaded. */
async function offersSetUpOnlyAfterLoading(
	canvasElement: HTMLElement,
	setUp: string,
) {
	const canvas = within(canvasElement);
	await expect(
		await canvas.findByText("The integrations did not load"),
	).toBeVisible();
	await expect(canvas.queryByRole("button", { name: setUp })).toBeNull();
	await expect(canvas.queryByText("Not configured")).toBeNull();
	await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
	await expect(
		await canvas.findByRole("button", { name: setUp }),
	).toBeVisible();
	await expect(canvas.queryByText("The integrations did not load")).toBeNull();
}

export const Overview: Story = {
	args: {
		path: ROUTE_PATHS.PRODUCT_INTEGRATIONS,
		children: <PlatformIntegrationsPage />,
	},
	play: ({ canvasElement }) =>
		offersSetUpOnlyAfterLoading(canvasElement, "Set up Clerk"),
};

export const Smtp: Story = {
	args: {
		path: ROUTE_PATHS.PRODUCT_INTEGRATION_SMTP,
		children: <SmtpIntegrationPage />,
	},
	play: ({ canvasElement }) =>
		offersSetUpOnlyAfterLoading(canvasElement, "Create SMTP integration"),
};

export const Clerk: Story = {
	args: {
		path: ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK,
		children: <ClerkIntegrationPage />,
	},
	play: ({ canvasElement }) =>
		offersSetUpOnlyAfterLoading(canvasElement, "Create Clerk instance"),
};
