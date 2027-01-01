import type { ProductEventsConfigResponse, ProductResponse } from "@/client";
import { ProductEventDeliveryStatus } from "@/client";
import { getProductEventsCatalogQueryKey } from "@/client/@tanstack/react-query.gen";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { expect, spyOn, userEvent, waitFor, within } from "storybook/test";

import { StoryQuery } from "@/lib/storybook/story-query";

import { ProductEventsForm } from "./ProductEventsForm";

const PRODUCT: ProductResponse = {
	id: "prd_2Nq8xKf3pLmR",
	tenant_id: "ten_2Nq8xKf3pLmR",
	name: "Echopoint",
	description: "Webhook testing",
	config: {
		protected: false,
		organization_api_keys: { prefix: "echopoint" },
	},
	created_at: "2026-08-01T09:00:00Z",
	updated_at: "2026-08-01T09:00:00Z",
};

const CONFIGURED_EVENTS: ProductEventsConfigResponse = {
	endpoint_url: "https://example.com/anchor/events",
	signing_secret_obfuscated: "whsec_••••",
	events: ["organization.created", "product_user.created"],
	delivery_status: ProductEventDeliveryStatus.NEVER_ATTEMPTED,
	consecutive_failed_calls: 0,
};

const CONFIGURED_PRODUCT: ProductResponse = {
	...PRODUCT,
	config: {
		protected: false,
		organization_api_keys: { prefix: "echopoint" },
		events: CONFIGURED_EVENTS,
	},
};

const CATALOG_DATA = {
	items: [
		{
			type: "organization.created",
			name: "Organization created",
			description: "Emitted when a new organization is created.",
			group_type: "internal" as const,
			group_name: "Organizations",
		},
		{
			type: "organization.updated",
			name: "Organization updated",
			description: "Emitted when an organization's details are updated.",
			group_type: "internal" as const,
			group_name: "Organizations",
		},
		{
			type: "product_user.created",
			name: "Product user created",
			description: "Emitted when a product user is created.",
			group_type: "internal" as const,
			group_name: "Users",
		},
		{
			type: "clerk.user.created",
			name: "Clerk user created",
			description:
				"Emitted when a product user is created from a Clerk webhook.",
			group_type: "integration" as const,
			group_name: "CLERK",
		},
	],
};

function StoryCatalogSeeder({ children }: { children: React.ReactNode }) {
	const queryClient = useQueryClient();
	const key = getProductEventsCatalogQueryKey({
		path: { product_id: PRODUCT.id },
	});
	queryClient.setQueryData(key, CATALOG_DATA);
	queryClient.setQueryDefaults(key, {
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: Number.POSITIVE_INFINITY,
	});
	return <>{children}</>;
}

function DeferredCatalogSeeder({ children }: { children: React.ReactNode }) {
	const queryClient = useQueryClient();
	const queryKey = getProductEventsCatalogQueryKey({
		path: { product_id: PRODUCT.id },
	});
	queryClient.setQueryDefaults(queryKey, { enabled: false });
	return (
		<>
			<button
				type="button"
				onClick={() =>
					queryClient
						.getQueryCache()
						.find({ queryKey })
						?.setState({
							error: new Error("Catalog request failed"),
							status: "error",
							fetchStatus: "idle",
						})
				}
			>
				Fail catalog
			</button>
			<button
				type="button"
				onClick={() => queryClient.setQueryData(queryKey, CATALOG_DATA)}
			>
				Load catalog
			</button>
			{children}
		</>
	);
}

function ProductRefreshFixture({ product }: { product: ProductResponse }) {
	const [currentProduct, setCurrentProduct] = React.useState(product);
	return (
		<>
			<button
				type="button"
				onClick={() =>
					setCurrentProduct({
						...currentProduct,
						updated_at: "2026-08-02T09:00:00Z",
					})
				}
			>
				Refresh product
			</button>
			<ProductEventsForm product={currentProduct} />
		</>
	);
}

const meta = {
	title: "Product/ProductEventsForm",
	component: ProductEventsForm,
	tags: ["autodocs"],
	args: {
		product: PRODUCT,
	},
	parameters: {
		layout: "fullscreen",
	},
	decorators: [
		(Story, context) => (
			<StoryQuery>
				{context.parameters.catalogDeferred ? (
					<DeferredCatalogSeeder>
						<div className="w-full p-6 lg:p-8">
							<Story />
						</div>
					</DeferredCatalogSeeder>
				) : (
					<StoryCatalogSeeder>
						<div className="w-full p-6 lg:p-8">
							<Story />
						</div>
					</StoryCatalogSeeder>
				)}
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductEventsForm>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("Clerk")).toBeVisible();
		await expect(canvas.queryByText("CLERK")).not.toBeInTheDocument();
		await expect(
			canvas.getByRole("textbox", { name: "Event endpoint URL" }),
		).toHaveValue("");
		await expect(
			canvas.queryByRole("button", { name: "Save endpoint" }),
		).not.toBeInTheDocument();
	},
};

export const Configured: Story = {
	args: {
		product: CONFIGURED_PRODUCT,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("textbox", { name: "Event endpoint URL" }),
		).toHaveValue("https://example.com/anchor/events");
		await expect(
			canvas.getByText(/Stored secret: whsec_••••/),
		).toBeInTheDocument();
		await expect(
			canvas.queryByRole("button", { name: "Save endpoint" }),
		).not.toBeInTheDocument();
	},
};

export const FailedDelivery: Story = {
	args: {
		product: {
			...CONFIGURED_PRODUCT,
			config: {
				...CONFIGURED_PRODUCT.config,
				events: {
					...CONFIGURED_EVENTS,
					delivery_status: ProductEventDeliveryStatus.FAILED,
					consecutive_failed_calls: 6,
				},
			},
		},
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByText(/6 consecutive failed calls/),
		).toBeInTheDocument();
	},
};

export const Dirty: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const input = canvas.getByRole("textbox", { name: "Event endpoint URL" });
		await userEvent.type(input, "https://example.com/anchor/events");
		await expect(canvas.getByText("Unsaved changes")).toBeVisible();
		await expect(
			canvas.getByRole("button", { name: "Save endpoint" }),
		).toBeEnabled();
		await userEvent.click(canvas.getByRole("button", { name: "Discard" }));
		await expect(input).toHaveValue("");
		await expect(
			canvas.queryByRole("button", { name: "Save endpoint" }),
		).not.toBeInTheDocument();
	},
};

export const WithSearchFilter: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const searchInput = canvas.getByPlaceholderText(/Filter events by name/);
		await userEvent.type(searchInput, "organization");
		await expect(await canvas.findByText("Organizations")).toBeInTheDocument();
		await expect(canvas.queryByText("Users")).not.toBeInTheDocument();
	},
};

export const CatalogUnavailable: Story = {
	parameters: { catalogDeferred: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Fail catalog" }));
		await expect(
			await canvas.findByText("Event catalog unavailable"),
		).toBeVisible();
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Event endpoint URL" }),
			"https://example.com/anchor/events",
		);
		await expect(
			canvas.getByRole("button", { name: "Save endpoint" }),
		).toBeDisabled();
	},
};

export const PreservesUnsavedEdits: Story = {
	render: (args) => <ProductRefreshFixture product={args.product} />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const input = canvas.getByRole("textbox", { name: "Event endpoint URL" });
		await userEvent.type(input, "https://example.com/anchor/events");
		await userEvent.click(canvas.getByRole("button", { name: "Deselect all" }));
		await userEvent.click(
			canvas.getByRole("button", { name: "Refresh product" }),
		);
		await expect(input).toHaveValue("https://example.com/anchor/events");
		await expect(canvas.getByText("0 selected")).toBeInTheDocument();
	},
};

export const CatalogLoadsAfterUrlEdit: Story = {
	parameters: { catalogDeferred: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Fail catalog" }));
		await expect(
			await canvas.findByText("Event catalog unavailable"),
		).toBeVisible();
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Event endpoint URL" }),
			"https://example.com/anchor/events",
		);
		await userEvent.click(canvas.getByRole("button", { name: "Load catalog" }));
		await expect(await canvas.findByText("4 selected")).toBeInTheDocument();
		await expect(
			canvas.getByRole("button", { name: "Save endpoint" }),
		).toBeEnabled();
	},
};

// Without a list, Anchor also delivers the event types that it adds later.
export const SavesEveryEventWithoutAList: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const bodies: string[] = [];
		const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
			async (input, init) => {
				bodies.push(await new Request(input, init).text());
				return Response.json(CONFIGURED_PRODUCT);
			},
		);
		try {
			await userEvent.type(
				canvas.getByRole("textbox", { name: "Event endpoint URL" }),
				"https://example.com/anchor/events",
			);
			await userEvent.click(
				canvas.getByRole("button", { name: "Save endpoint" }),
			);
			await waitFor(() => expect(bodies).toHaveLength(1));
			await expect(JSON.parse(bodies[0]).config.events).toEqual({
				endpoint_url: "https://example.com/anchor/events",
			});
		} finally {
			fetchSpy.mockRestore();
		}
	},
};
