import { client } from "@/client";
import { searchProductsOptions } from "@/client/@tanstack/react-query.gen";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { ROUTE_PATHS } from "@/routes/routePaths";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useQuery } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { expect, screen, userEvent, within } from "storybook/test";
import { AuthenticatedLayout } from "./AuthenticatedLayout";

function ProductList() {
	const { data } = useQuery(
		searchProductsOptions({ body: { pagination: { limit: 10, offset: 0 } } }),
	);
	return <p>List: {data?.items.map((product) => product.name).join(", ")}</p>;
}

function UnsavedEdit() {
	const { status, proceed, reset } = useBlocker({
		shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname,
		enableBeforeUnload: false,
		withResolver: true,
	});
	return (
		<>
			<label>
				Flows limit <input />
			</label>
			{status === "blocked" ? (
				<div role="alertdialog" aria-label="Leave without saving?">
					<button type="button" onClick={reset}>
						Stay
					</button>
					<button type="button" onClick={proceed}>
						Discard and leave
					</button>
				</div>
			) : null}
		</>
	);
}

const meta = {
	title: "Layout/AuthenticatedLayout",
	component: AuthenticatedLayout,
	parameters: { layout: "fullscreen", path: ROUTE_PATHS.PRODUCT_ROLES },
	args: { children: <p>Roles of the product</p> },
	decorators: [
		(Story, { parameters }) => (
			<StoryQuery>
				<StoryRouter initialPath={parameters.path}>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
	beforeEach: () => {
		let productsFail = true;
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				if (new URL(request.url).pathname === "/v1/me")
					return Response.json({ id: "puser_story", email: "ada@example.com" });
				if (productsFail) {
					productsFail = false;
					return Response.json(
						{
							errors: [
								{ code: "INTERNAL_ERROR", message: "Products unavailable" },
							],
						},
						{ status: 503 },
					);
				}
				return Response.json({
					items: [{ id: "prd_story", name: "Acme" }],
					total: 1,
				});
			},
		});
		return () => client.setConfig(previous);
	},
} satisfies Meta<typeof AuthenticatedLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Products that could not be read are not the same as having none. */
export const ProductsFailedToLoad: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("Couldn’t load your products"),
		).toBeVisible();
		await expect(canvas.getByText("Products unavailable")).toBeVisible();
		await expect(
			canvas.queryByText("Create your first product"),
		).not.toBeInTheDocument();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(await canvas.findByText("Roles of the product")).toBeVisible();
	},
};

/** A product created from the switcher also reaches the list on the page. */
export const CreateReachesTheList: Story = {
	args: { children: <ProductList /> },
	parameters: { path: ROUTE_PATHS.PRODUCTS },
	beforeEach: () => {
		const items = [{ id: "prd_story", name: "Acme" }];
		return installFakeFetch(async (request) => {
			const { pathname } = new URL(request.url);
			if (pathname === "/v1/me")
				return Response.json({ id: "puser_story", email: "ada@example.com" });
			if (pathname === "/v1/products") {
				const created = { id: "prd_new", ...(await request.json()) };
				items.push(created);
				return Response.json(created, { status: 201 });
			}
			return Response.json({ items: [...items], total: items.length });
		});
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("List: Acme")).toBeVisible();
		await userEvent.click(
			canvas.getByRole("button", {
				name: "Switch product, current: Platform, Acme",
			}),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "Create product" }),
		);
		const dialog = within(await screen.findByRole("dialog"));
		await userEvent.type(dialog.getByLabelText("Product name"), "Borealis");
		await userEvent.click(
			dialog.getByRole("button", { name: "Create product" }),
		);
		await expect(await canvas.findByText("List: Acme, Borealis")).toBeVisible();
		await expect(
			await canvas.findByRole("button", {
				name: "Switch product, current: Platform, Borealis",
			}),
		).toBeVisible();
	},
};

/** A page with unsaved edits is asked before the product changes under it. */
export const SwitchAsksAboutUnsavedEdits: Story = {
	args: { children: <UnsavedEdit /> },
	parameters: { path: "/organizations/license/org_story" },
	beforeEach: () => {
		const items = [
			{ id: "prd_story", name: "Acme" },
			{ id: "prd_other", name: "Borealis" },
		];
		localStorage.setItem("selectedProductId", "prd_story");
		const restoreFetch = installFakeFetch(async (request) => {
			const { pathname } = new URL(request.url);
			if (pathname === "/v1/me")
				return Response.json({ id: "puser_story", email: "ada@example.com" });
			if (pathname === "/v1/products") {
				const created = { id: "prd_new", ...(await request.json()) };
				items.push(created);
				return Response.json(created, { status: 201 });
			}
			return Response.json({ items: [...items], total: items.length });
		});
		return () => {
			restoreFetch();
			localStorage.removeItem("selectedProductId");
		};
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const openSwitcher = async (current: string) =>
			userEvent.click(
				await canvas.findByRole("button", {
					name: `Switch product, current: Platform, ${current}`,
				}),
			);
		const answer = async (name: string) =>
			userEvent.click(await canvas.findByRole("button", { name }));
		await userEvent.type(await canvas.findByLabelText("Flows limit"), "42");

		await openSwitcher("Acme");
		await userEvent.click(
			await screen.findByRole("menuitemradio", { name: /Borealis/ }),
		);
		await answer("Stay");
		await expect(canvas.getByLabelText("Flows limit")).toHaveValue("42");
		await expect(localStorage.getItem("selectedProductId")).toBe("prd_story");

		await openSwitcher("Acme");
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "Create product" }),
		);
		const dialog = within(await screen.findByRole("dialog"));
		await userEvent.type(dialog.getByLabelText("Product name"), "Cobalt");
		await userEvent.click(
			dialog.getByRole("button", { name: "Create product" }),
		);
		await answer("Stay");
		await expect(canvas.getByLabelText("Flows limit")).toHaveValue("42");

		await openSwitcher("Acme");
		await userEvent.click(
			await screen.findByRole("menuitemradio", { name: /Borealis/ }),
		);
		await answer("Discard and leave");
		await expect(
			await canvas.findByRole("button", {
				name: "Switch product, current: Platform, Borealis",
			}),
		).toBeVisible();
		await expect(canvas.getByLabelText("Flows limit")).toHaveValue("");
	},
};
