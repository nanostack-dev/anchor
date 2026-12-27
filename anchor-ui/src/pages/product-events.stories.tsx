import {
	ProductEventDeliveryStatus,
	type ProductRequest,
	type ProductResponse,
} from "@/client";
import { client } from "@/client/client.gen";
import { ProductProvider } from "@/context/product/ProductContext";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";
import ProductEventsPage from "./product-events";

const EVENTS = {
	endpoint_url: "https://old.example.com/events",
	signing_secret_obfuscated: "whsec_••••",
	events: ["organization.created"],
	delivery_status: ProductEventDeliveryStatus.NEVER_ATTEMPTED,
	consecutive_failed_calls: 0,
};
const PRODUCT: ProductResponse = {
	id: "prd_2Nq8xKf3pLmR",
	tenant_id: "ten_2Nq8xKf3pLmR",
	name: "Echopoint",
	config: {
		protected: false,
		organization_api_keys: { prefix: "echopoint" },
		events: EVENTS,
	},
	created_at: "2026-08-01T09:00:00Z",
	updated_at: "2026-08-01T09:00:00Z",
};
const CATALOG = {
	items: ["organization.created", "organization.updated"].map((type) => ({
		type,
		name: type,
		description: type,
		group_type: "internal",
		group_name: "Organizations",
	})),
};
const saveRequest = fn();
const reloadRequest = fn();
let refusals: Response[] = [];
let releaseSave = () => {};
let releaseReload = () => {};

const meta = {
	title: "Pages/ProductEvents",
	component: ProductEventsPage,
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
	beforeEach: () => {
		saveRequest.mockClear();
		reloadRequest.mockClear();
		refusals = [];
		let stored = PRODUCT;
		const saveAnswer = new Promise<void>((resolve) => {
			releaseSave = resolve;
		});
		const reloadAnswer = new Promise<void>((resolve) => {
			releaseReload = resolve;
		});
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				const path = new URL(request.url).pathname;
				if (path.endsWith("/catalog")) return Response.json(CATALOG);
				if (request.method === "PUT") {
					const body: ProductRequest = await request.json();
					saveRequest(body);
					const refusal = refusals.shift();
					if (refusal) return refusal;
					await saveAnswer;
					stored = {
						...stored,
						config: {
							...stored.config,
							events: {
								...EVENTS,
								endpoint_url: body.config?.events?.endpoint_url ?? "",
								events: body.config?.events?.events ?? [],
							},
						},
					};
					return Response.json(stored);
				}
				if (saveRequest.mock.calls.length > 0) {
					reloadRequest();
					await reloadAnswer;
				}
				return Response.json(
					path.endsWith("/products/search")
						? { items: [stored], total: 1 }
						: stored,
				);
			},
		});
		return () => client.setConfig(previous);
	},
} satisfies Meta<typeof ProductEventsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The saved endpoint stays on screen while the product is read again. */
export const ASavedEndpointStaysDuringTheReload: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("checkbox", { name: /^organization.updated/ });
		const endpoint = canvas.getByLabelText("Event endpoint URL");
		await userEvent.clear(endpoint);
		await userEvent.type(endpoint, "https://new.example.com/events");
		await userEvent.click(
			canvas.getByRole("button", { name: "Save endpoint" }),
		);
		await waitFor(() => expect(saveRequest).toHaveBeenCalledOnce());
		await expect(
			canvas.getByRole("checkbox", { name: /^organization.updated/ }),
		).toHaveAttribute("aria-disabled", "true");
		releaseSave();
		await waitFor(() => expect(reloadRequest).toHaveBeenCalled());
		await waitFor(() => expect(endpoint).toBeEnabled());
		await expect(endpoint).toHaveValue("https://new.example.com/events");
		releaseReload();
		await expect(endpoint).toHaveValue("https://new.example.com/events");
	},
};

/** The page says why, and keeps what was typed for another try. */
export const ARefusedEndpointStaysInTheForm: Story = {
	play: async ({ canvasElement }) => {
		refusals = [
			Response.json(
				{
					errors: [
						{
							code: "invalid_request",
							message: "The endpoint has a private address.",
						},
					],
				},
				{ status: 400 },
			),
		];
		const canvas = within(canvasElement);
		await canvas.findByRole("checkbox", { name: /^organization.updated/ });
		const endpoint = canvas.getByLabelText("Event endpoint URL");
		await userEvent.clear(endpoint);
		await userEvent.type(endpoint, "https://10.0.0.1/events");
		await userEvent.click(
			canvas.getByRole("button", { name: "Save endpoint" }),
		);
		await expect(
			await screen.findByText("The event endpoint was not saved"),
		).toBeVisible();
		await expect(endpoint).toHaveValue("https://10.0.0.1/events");
		await waitFor(() =>
			expect(
				canvas.getByRole("button", { name: "Save endpoint" }),
			).toBeEnabled(),
		);
	},
};
