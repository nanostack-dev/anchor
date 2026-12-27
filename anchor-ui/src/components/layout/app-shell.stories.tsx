import type { ProductResponse } from "@/client";
import { getCurrentUserQueryKey } from "@/client/@tanstack/react-query.gen";
import { client } from "@/client/client.gen";
import { AuthenticatedLayout } from "@/components/layout/AuthenticatedLayout";
import { useProduct } from "@/context/product/ProductContext";
import { allProductsQueryKey } from "@/hooks/useAllProducts";
import { ROUTE_PATHS } from "@/routes/routePaths";
import { Heading, Stack, Text } from "@nanostackorg/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	Outlet,
	RouterProvider,
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

const products: ProductResponse[] = ["Echopoint", "Anchor"].map((name) => ({
	id: `prd_${name.toLowerCase()}`,
	tenant_id: "tenant_story",
	name,
	config: { protected: false, organization_api_keys: { prefix: "org_" } },
	created_at: "2026-10-03T12:00:00Z",
	updated_at: "2026-10-03T12:00:00Z",
}));

const worstCaseProducts: ProductResponse[] = [
	{
		...products[0],
		id: "prd_northwind",
		name: "NorthwindEnterpriseCustomerIdentityAndAccessManagementProductionPlatformForEuropeanFinancialServices",
		description:
			"Production identity and access management for European financial services teams, customer onboarding, regional compliance operations and partner integrations across multiple organizations.",
	},
	{ ...products[1], id: "prd_ai", name: "AI", description: undefined },
	{
		...products[0],
		id: "prd_tokyo",
		name: "日本市場の顧客認証基盤 🛡️",
		description: "Customer authentication for the Japanese market.",
	},
	{
		...products[1],
		id: "prd_zurich",
		name: "Zürich Enterprise Operations – Customer Identity & Partner Access",
		description: "",
	},
];

function ShellDestination({ section }: { section: string }) {
	const { currentProduct } = useProduct();
	return (
		<div className="mx-auto w-full max-w-[83rem] min-w-0 p-4 wrap-anywhere lg:p-6">
			<Stack gap={3}>
				<Heading level={1}>
					{section} for {currentProduct?.name ?? "no selected product"}
				</Heading>
				<Text>Content follows the current route and selected product.</Text>
			</Stack>
		</div>
	);
}

function ShellHarness({
	availableProducts,
	initialPath = ROUTE_PATHS.INDEX,
}: {
	availableProducts: ProductResponse[];
	initialPath?: string;
}) {
	const [queryClient] = useState(() => {
		const queryClient = new QueryClient({
			defaultOptions: {
				queries: {
					enabled: false,
					retry: false,
					staleTime: Number.POSITIVE_INFINITY,
				},
			},
		});
		queryClient.setQueryData(getCurrentUserQueryKey(), {
			id: "user_story",
			email: "admin@example.com",
			role: "ADMIN",
		});
		queryClient.setQueryData(allProductsQueryKey, { items: availableProducts });
		return queryClient;
	});
	const [router] = useState(() => {
		const root = createRootRoute({
			component: () => (
				<AuthenticatedLayout>
					<Outlet />
				</AuthenticatedLayout>
			),
		});
		const routes = [
			{ path: ROUTE_PATHS.INDEX, section: "Overview" },
			{ path: ROUTE_PATHS.PRODUCT_RESOURCE_TYPES, section: "Resource types" },
			{ path: ROUTE_PATHS.PRODUCT_ROLES, section: "Roles" },
			{ path: ROUTE_PATHS.PRODUCT_ROLE_DETAIL, section: "Role" },
			{ path: ROUTE_PATHS.PRODUCTS, section: "Products" },
			{ path: ROUTE_PATHS.SETTINGS_USER, section: "Account settings" },
			{ path: ROUTE_PATHS.SETTINGS_APP, section: "App settings" },
		].map(({ path, section }) =>
			createRoute({
				getParentRoute: () => root,
				path,
				component: () => <ShellDestination section={section} />,
			}),
		);
		return createRouter({
			routeTree: root.addChildren(routes),
			history: createMemoryHistory({ initialEntries: [initialPath] }),
		});
	});
	return (
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>
	);
}

const meta = {
	title: "Layout/AppShell",
	component: ShellHarness,
	args: { availableProducts: products },
	parameters: {
		layout: "fullscreen",
		viewport: {
			options: {
				phone: { name: "Phone", styles: { width: "390px", height: "844px" } },
				smallPhone: {
					name: "Small phone",
					styles: { width: "320px", height: "851px" },
				},
				tablet: {
					name: "Tablet",
					styles: { width: "768px", height: "1024px" },
				},
				desktop: {
					name: "Desktop",
					styles: { width: "1200px", height: "900px" },
				},
			},
		},
	},
	globals: { viewport: { value: "desktop", isRotated: false } },
	beforeEach: () => {
		const previousProduct = localStorage.getItem("selectedProductId");
		localStorage.removeItem("selectedProductId");
		const previousConfig = client.getConfig();
		client.setConfig({
			fetch: async () => {
				throw new Error(
					"Shell stories must use cached fixtures without backend calls",
				);
			},
		});
		return () => {
			client.setConfig(previousConfig);
			if (previousProduct === null)
				localStorage.removeItem("selectedProductId");
			else localStorage.setItem("selectedProductId", previousProduct);
		};
	},
} satisfies Meta<typeof ShellHarness>;

export default meta;
type Story = StoryObj<typeof meta>;

const switcher = (canvasElement: HTMLElement) =>
	within(canvasElement).getByRole("button", {
		name: /^Switch product, current:/,
	});

export const WorstCase: Story = {
	args: { availableProducts: worstCaseProducts },
	play: async ({ canvasElement }) => {
		await userEvent.click(switcher(canvasElement));
		const menu = await screen.findByRole("menu");
		for (const product of worstCaseProducts)
			await expect(
				within(menu).getByRole("menuitemradio", {
					name: new RegExp(product.name.slice(0, 12)),
				}),
			).toBeVisible();
		await expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth + 1);
	},
};

/** Every product stays within reach of the switcher, and so do the links below them. */
export const ManyProducts: Story = {
	args: {
		availableProducts: Array.from({ length: 150 }, (_, index) => ({
			...products[1],
			id: `prd_${index}`,
			name: `Product ${index + 1}`,
		})),
	},
	play: async ({ canvasElement }) => {
		await userEvent.click(switcher(canvasElement));
		const menu = await screen.findByRole("menu");
		await expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			window.innerHeight,
		);
		const last = within(menu).getByRole("menuitemradio", {
			name: /^Product 150$/,
		});
		last.scrollIntoView();
		await userEvent.click(last);
		await waitFor(() =>
			expect(switcher(canvasElement)).toHaveAccessibleName(
				"Switch product, current: Platform, Product 150",
			),
		);
	},
};

export const One: Story = {
	args: { availableProducts: products.slice(0, 1) },
};

export const NoProduct: Story = {
	args: { availableProducts: [], initialPath: ROUTE_PATHS.PRODUCT_ROLES },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(switcher(canvasElement)).toHaveAccessibleName(
			"Switch product, current: Platform, No product",
		);
		await expect(
			await canvas.findByRole("heading", { name: "Create your first product" }),
		).toBeVisible();
	},
};

export const DesktopNavigationAndProductSwitch: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole("heading", { name: "Overview for Echopoint" }),
		).toBeVisible();
		await userEvent.click(
			canvas.getByRole("link", { name: "Roles & permissions" }),
		);
		await expect(
			await canvas.findByRole("heading", {
				name: "Resource types for Echopoint",
			}),
		).toBeVisible();
		await userEvent.click(canvas.getByRole("link", { name: "Roles" }));
		await expect(
			await canvas.findByRole("heading", { name: "Roles for Echopoint" }),
		).toBeVisible();
		await expect(
			canvas.getByRole("link", { name: "Roles & permissions" }),
		).toHaveAttribute("aria-current", "page");
		await userEvent.click(switcher(canvasElement));
		await userEvent.click(
			await screen.findByRole("menuitemradio", { name: /^Anchor$/ }),
		);
		await expect(
			await canvas.findByRole("heading", { name: "Roles for Anchor" }),
		).toBeVisible();
		await expect(switcher(canvasElement)).toHaveAccessibleName(
			"Switch product, current: Platform, Anchor",
		);
	},
};

export const DetailPageSwitchLandsOnTheList: Story = {
	args: { initialPath: "/products/resources/roles/role_1" },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("heading", { name: "Role for Echopoint" });
		await userEvent.click(switcher(canvasElement));
		await userEvent.click(
			await screen.findByRole("menuitemradio", { name: /^Anchor$/ }),
		);
		await expect(
			await canvas.findByRole("heading", { name: "Roles for Anchor" }),
		).toBeVisible();
	},
};

/** A link in a menu of the top bar opens its page and closes the menu, by mouse and by keyboard. */
export const MenuLinksCloseTheirMenu: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		for (const [menuName, link, section] of [
			[/^Switch product/, "All products", "Products"],
			["Open account menu", "Account settings", "Account settings"],
			["Open account menu", "App settings", "App settings"],
		] as const) {
			await userEvent.click(
				await canvas.findByRole("button", { name: menuName }),
			);
			await userEvent.click(
				await screen.findByRole("menuitem", { name: link }),
			);
			await expect(
				await canvas.findByRole("heading", {
					name: `${section} for Echopoint`,
				}),
			).toBeVisible();
			await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
		}

		canvas.getByRole("button", { name: /^Switch product/ }).focus();
		await userEvent.keyboard("{Enter}");
		const allProducts = await screen.findByRole("menuitem", {
			name: "All products",
		});
		await userEvent.keyboard("{End}");
		await waitFor(() => expect(allProducts).toHaveFocus());
		await userEvent.keyboard("{Enter}");
		await expect(
			await canvas.findByRole("heading", { name: "Products for Echopoint" }),
		).toBeVisible();
		await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
	},
};

export const PhoneDrawer: Story = {
	args: { availableProducts: worstCaseProducts },
	globals: { viewport: { value: "phone", isRotated: false } },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			canvas.getByRole("button", { name: "Open navigation" }),
		);
		const navigation = await screen.findByRole("navigation", { name: "Main" });
		await expect(
			within(navigation).getByRole("link", { name: "Products" }),
		).toBeVisible();
		await waitFor(() =>
			expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
				window.innerWidth,
			),
		);
	},
};

export const SmallPhoneHeader: Story = {
	args: { availableProducts: worstCaseProducts },
	globals: { viewport: { value: "smallPhone", isRotated: false } },
	play: async ({ canvasElement }) => {
		const trigger = switcher(canvasElement);
		await expect(trigger).toBeVisible();
		const box = trigger.getBoundingClientRect();
		await expect(box.right).toBeLessThanOrEqual(window.innerWidth);
	},
};
