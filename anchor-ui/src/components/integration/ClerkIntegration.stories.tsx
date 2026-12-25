import {
	IntegrationInstanceStatus,
	IntegrationProviderType,
	client,
} from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { ROUTE_PATHS } from "@/routes/routePaths";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import ClerkIntegrationPage from "./ClerkIntegration";

const timestamps = {
	created_at: "2026-10-03T12:00:00Z",
	updated_at: "2026-10-03T12:00:00Z",
};
const product = { ...timestamps, id: "prd_story", name: "Acme" };
const updateRequest = fn();

const meta = {
	title: "Integration/ClerkIntegration",
	component: ClerkIntegrationPage,
	parameters: { layout: "fullscreen" },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter
					routePath={ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK}
					initialPath={ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK.replace(
						"$productId",
						product.id,
					)}
				>
					<ProductProvider>
						<Story />
					</ProductProvider>
				</StoryRouter>
			</StoryQuery>
		),
	],
	beforeEach: () => {
		updateRequest.mockClear();
		const instance = {
			...timestamps,
			id: "iint_story",
			product_id: product.id,
			provider_type: IntegrationProviderType.CLERK,
			config_version: 1,
			is_enabled: true,
			status: IntegrationInstanceStatus.ACTIVE,
		};
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				const path = new URL(request.url).pathname;
				if (path.endsWith("/products/search"))
					return Response.json({ items: [product], total: 1 });
				if (path.endsWith("/integrations"))
					return Response.json({ items: [instance], count: 1 });
				if (request.method === "PUT" || request.method === "PATCH") {
					updateRequest(await request.json());
					return Response.json(instance);
				}
				return Response.json({ items: [] });
			},
		});
		return () => client.setConfig(previous);
	},
} satisfies Meta<typeof ClerkIntegrationPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WebhookSecretIsTrimmed: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const secret = await canvas.findByLabelText("Webhook secret");
		await userEvent.type(secret, "  whsec_c3Rvcnk=  ");
		await userEvent.click(
			canvas.getByRole("button", { name: "Update configuration" }),
		);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenLastCalledWith({
				is_enabled: true,
				webhook_secret: "whsec_c3Rvcnk=",
			}),
		);
	},
};

export const BlankWebhookSecretKeepsTheStoredOne: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(await canvas.findByLabelText("Webhook secret"), "   ");
		await userEvent.click(canvas.getByRole("switch"));
		await userEvent.click(
			canvas.getByRole("button", { name: "Update configuration" }),
		);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenLastCalledWith({ is_enabled: false }),
		);
	},
};
