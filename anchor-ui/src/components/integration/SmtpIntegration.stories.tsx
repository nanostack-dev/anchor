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
import SmtpIntegrationPage from "./SmtpIntegration";

const timestamps = {
	created_at: "2026-10-03T12:00:00Z",
	updated_at: "2026-10-03T12:00:00Z",
};
const product = { ...timestamps, id: "prd_story", name: "Acme" };
const updateRequest = fn();

const meta = {
	title: "Integration/SmtpIntegration",
	component: SmtpIntegrationPage,
	parameters: { layout: "fullscreen" },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter
					routePath={ROUTE_PATHS.PRODUCT_INTEGRATION_SMTP}
					initialPath={ROUTE_PATHS.PRODUCT_INTEGRATION_SMTP.replace(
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
			provider_type: IntegrationProviderType.SMTP,
			config_version: 1,
			is_enabled: true,
			status: IntegrationInstanceStatus.ACTIVE,
			public_config: {
				host: "smtp.example.com",
				port: 2525,
				username: "mailer",
				from_address: "hello@example.com",
			},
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
} satisfies Meta<typeof SmtpIntegrationPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PortOutOfRangeIsRefused: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const port = await canvas.findByDisplayValue("2525");
		const save = canvas.getByRole("button", { name: "Update configuration" });
		for (const wrong of ["abc", "0", "25x", "70000"]) {
			await userEvent.clear(port);
			await userEvent.type(port, wrong);
			await userEvent.click(save);
			await expect(
				await canvas.findByText("Port must be 1–65535"),
			).toBeVisible();
		}
		await expect(updateRequest).not.toHaveBeenCalled();

		await userEvent.clear(port);
		await userEvent.click(save);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenCalledWith(
				expect.objectContaining({
					config: expect.objectContaining({ port: 587 }),
				}),
			),
		);
	},
};
