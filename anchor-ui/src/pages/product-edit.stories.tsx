import type { ProductResponse } from "@/client";
import { ProductProvider, useProduct } from "@/context/product/ProductContext";
import { holdReads } from "@/lib/storybook/hold-reads";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { ROUTE_PATHS } from "@/routes/routePaths";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";
import ProductEditPage from "./product-edit";

const PRODUCT: ProductResponse = {
	id: "prd_story",
	tenant_id: "tenant_story",
	name: "Lumen Docs",
	config: { protected: false, organization_api_keys: { prefix: "lumen" } },
	created_at: "2026-11-30T04:31:00Z",
	updated_at: "2026-11-30T04:31:00Z",
};

const OTHER_PRODUCT: ProductResponse = {
	...PRODUCT,
	id: "prd_other",
	name: "Lumen Billing",
};

let answers: Response[] = [];
let refusals: Response[] = [];
const saveRequest = fn();

function Addresses() {
	const navigate = useNavigate();
	return [PRODUCT, OTHER_PRODUCT].map(({ id, name }) => (
		<button
			key={id}
			type="button"
			onClick={() =>
				void navigate({
					to: ROUTE_PATHS.PRODUCT_EDIT,
					params: { productId: id },
				})
			}
		>
			Go to {name}
		</button>
	));
}

function LeavablePage() {
	const [open, setOpen] = useState(true);
	return (
		<>
			<button type="button" onClick={() => setOpen(!open)}>
				{open ? "Leave the page" : "Open the page"}
			</button>
			{open ? <ProductEditPage /> : null}
		</>
	);
}

function CurrentProduct() {
	const { currentProduct } = useProduct();
	return <p>Current product: {currentProduct?.name}</p>;
}

const meta = {
	title: "Product/ProductEditPage",
	component: ProductEditPage,
	parameters: { layout: "fullscreen" },
	beforeEach: () => {
		refusals = [];
		let saved = PRODUCT;
		saveRequest.mockClear();
		return installFakeFetch(async (request) => {
			if (new URL(request.url).pathname.endsWith("/search"))
				return Response.json({ items: [saved], total: 1 });
			if (request.url.endsWith(OTHER_PRODUCT.id))
				return Response.json(OTHER_PRODUCT);
			if (request.method === "PUT") {
				const changes = await request.json();
				saveRequest(changes);
				const refusal = refusals.shift();
				if (refusal) return refusal;
				saved = { ...saved, ...changes };
			}
			return answers.shift() ?? Response.json(saved);
		});
	},
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter
					routePath={ROUTE_PATHS.PRODUCT_EDIT}
					initialPath="/products/prd_story/edit"
				>
					<ProductProvider>
						<CurrentProduct />
						<Story />
					</ProductProvider>
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductEditPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The address names a product that is not there. */
export const Missing: Story = {
	beforeEach: () => {
		answers = [new Response(null, { status: 404 })];
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("Product not found")).toBeVisible();
		await expect(
			canvas.getByRole("link", { name: "All products" }),
		).toHaveAttribute("href", "/products");
	},
};

/** The API refuses an address that cannot be a product ID, which is the same to the person. */
export const MalformedId: Story = {
	...Missing,
	beforeEach: () => {
		answers = [new Response(null, { status: 400 })];
	},
};

/** A product that could not be read is not a missing one, and can be read again. */
export const FailedToLoad: Story = {
	beforeEach: () => {
		answers = Array.from(
			{ length: 4 },
			() => new Response(null, { status: 503 }),
		);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The product did not load", undefined, {
				timeout: 10_000,
			}),
		).toBeVisible();
		await expect(canvas.queryByText("Product not found")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(await canvas.findByLabelText("Product name")).toHaveValue(
			"Lumen Docs",
		);
	},
};

/** The shell shows the new name at once, without a reload. */
export const RenameReachesTheShell: Story = {
	beforeEach: () => {
		answers = [];
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("Current product: Lumen Docs");
		const name = await canvas.findByLabelText("Product name");
		await userEvent.clear(name);
		await userEvent.type(name, "Lumen Books");
		await userEvent.click(
			canvas.getByRole("button", { name: "Update product" }),
		);
		await expect(
			await canvas.findByText("Current product: Lumen Books"),
		).toBeVisible();
	},
};

/** The browser's Back button leads from one product straight to another. */
export const AnEditStaysWithItsProduct: Story = {
	beforeEach: () => {
		answers = [];
	},
	render: () => (
		<>
			<Addresses />
			<ProductEditPage />
		</>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByLabelText("Product name")).toHaveValue(
			PRODUCT.name,
		);
		await userEvent.click(
			canvas.getByRole("button", { name: `Go to ${OTHER_PRODUCT.name}` }),
		);
		await waitFor(() =>
			expect(canvas.getByLabelText("Product name")).toHaveValue(
				OTHER_PRODUCT.name,
			),
		);
		await userEvent.type(canvas.getByLabelText("Product name"), " edited");
		await userEvent.click(
			canvas.getByRole("button", { name: `Go to ${PRODUCT.name}` }),
		);
		await waitFor(() =>
			expect(
				canvas.getByText(
					`The name, description and configuration of ${PRODUCT.name}.`,
				),
			).toBeVisible(),
		);
		await expect(canvas.getByLabelText("Product name")).toHaveValue(
			PRODUCT.name,
		);
		await expect(
			canvas.getByRole("button", { name: "Update product" }),
		).toBeDisabled();
	},
};

/** Opened again right after a save, the form holds what was saved. */
export const ASaveShowsBeforeTheReload: Story = {
	beforeEach: () => {
		answers = [];
	},
	render: () => <LeavablePage />,
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByLabelText("Product name");
		await userEvent.clear(name);
		await userEvent.type(name, "Lumen Books");
		holdReads(`/products/${PRODUCT.id}`);
		await userEvent.click(
			canvas.getByRole("button", { name: "Update product" }),
		);
		await waitFor(() => expect(saveRequest).toHaveBeenCalledOnce());
		await canvas.findByText("Current product: Lumen Books");
		await userEvent.click(
			canvas.getByRole("button", { name: "Leave the page" }),
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Open the page" }),
		);
		await expect(await canvas.findByLabelText("Product name")).toHaveValue(
			"Lumen Books",
		);
	},
};

/** The page says why, and keeps what was typed for another try. */
export const ARefusedSaveKeepsTheEdits: Story = {
	beforeEach: () => {
		answers = [];
		refusals = [
			Response.json(
				{
					errors: [
						{
							code: "product_name_taken",
							message: "A product with this name already exists.",
						},
					],
				},
				{ status: 409 },
			),
		];
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByLabelText("Product name");
		await userEvent.clear(name);
		await userEvent.type(name, OTHER_PRODUCT.name);
		const save = canvas.getByRole("button", { name: "Update product" });
		await userEvent.click(save);
		await expect(
			await screen.findByText("The product was not updated"),
		).toBeVisible();
		await expect(name).toHaveValue(OTHER_PRODUCT.name);
		await waitFor(() => expect(save).toBeEnabled());
		await userEvent.click(save);
		await canvas.findByText(`Current product: ${OTHER_PRODUCT.name}`);
		await expect(saveRequest).toHaveBeenCalledTimes(2);
	},
};
