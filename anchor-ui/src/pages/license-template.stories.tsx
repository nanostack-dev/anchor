import {
	LicenseFieldType,
	type LicenseSchemaResponse,
	type LicenseTemplateResponse,
	LicenseTemplateStatus,
	UsageShape,
	client,
} from "@/client";
import { LicenseTemplateDatatable } from "@/components/license/LicenseTemplateDatatable";
import { ProductProvider } from "@/context/product/ProductContext";
import { failReads } from "@/lib/storybook/fail-reads";
import { ROUTE_PATHS } from "@/routes/routePaths";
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
import LicenseTemplatePage from "./license-template";

const TIMESTAMPS = {
	created_at: "2026-08-16T17:27:00Z",
	updated_at: "2026-08-16T17:27:00Z",
};
const TEMPLATE: LicenseTemplateResponse = {
	...TIMESTAMPS,
	id: "ltm_test",
	product_id: "prd_test",
	name: "Enterprise",
	status: LicenseTemplateStatus.ACTIVE,
	values: { max_flows: 10000 },
};
const STARTER: LicenseTemplateResponse = {
	...TEMPLATE,
	id: "ltm_starter",
	name: "Starter",
	description: "Bundles invoicing seats",
	values: { max_flows: 10 },
};
const SCHEMA: LicenseSchemaResponse = {
	...TIMESTAMPS,
	id: "lsc_test",
	product_id: "prd_test",
	fields: [
		{
			...TIMESTAMPS,
			id: "lfd_flows",
			name: "max_flows",
			type: LicenseFieldType.LIMIT,
			usage_shape: UsageShape.GAUGE,
			rules: {},
		},
	],
};
const DETAIL_PATH = "/products/licensing/templates/ltm_test";

function TemplateRouteHarness({ initialPath }: { initialPath: string }) {
	const [queryClient] = useState(
		() => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
	);
	const [router] = useState(() => {
		const root = createRootRoute({
			component: () => (
				<ProductProvider>
					<Outlet />
				</ProductProvider>
			),
		});
		const detail = createRoute({
			getParentRoute: () => root,
			path: ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATE_DETAIL,
			validateSearch: (search: Record<string, unknown>) => ({
				edit: search.edit === true || search.edit === "true",
			}),
			component: () => {
				const { templateId } = detail.useParams();
				const { edit } = detail.useSearch();
				return <LicenseTemplatePage templateId={templateId} editing={edit} />;
			},
		});
		const list = createRoute({
			getParentRoute: () => root,
			path: ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATES,
			component: () => <LicenseTemplateDatatable productId="prd_test" />,
		});
		const create = createRoute({
			getParentRoute: () => root,
			path: ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATE_NEW,
			component: () => <LicenseTemplatePage />,
		});
		return createRouter({
			routeTree: root.addChildren([detail, list, create]),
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
	title: "License/LicenseTemplateRoutes",
	component: TemplateRouteHarness,
	args: { initialPath: DETAIL_PATH },
	parameters: { layout: "fullscreen", templateStatus: 200 },
	beforeEach: ({ parameters }) => {
		const previous = client.getConfig();
		let saved = TEMPLATE;
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				const path = new URL(request.url).pathname;
				if (path === "/v1/products/search")
					return Response.json({
						items: [
							{
								...TIMESTAMPS,
								id: "prd_test",
								tenant_id: "tenant_test",
								name: "Echopoint",
							},
						],
						total: 1,
					});
				if (path.endsWith("/licensing/schema")) return Response.json(SCHEMA);
				if (path.endsWith("/licensing/templates/search")) {
					const { full_text_search: term } = await request.json();
					const items = parameters.searchableDescription
						? [saved, STARTER].filter(
								(template) =>
									!term ||
									`${template.name} ${template.description ?? ""}`
										.toLowerCase()
										.includes(String(term).toLowerCase()),
							)
						: [saved];
					return Response.json({
						items,
						count: items.length,
						total: items.length,
					});
				}
				if (path.endsWith("/licensing/templates/ltm_test")) {
					if (parameters.templateStatus !== 200)
						return new Response(null, { status: parameters.templateStatus });
					if (request.method === "PUT")
						saved = { ...saved, ...(await request.json()) };
					return Response.json(saved);
				}
				throw new Error(`Unexpected request: ${request.method} ${path}`);
			},
		});
		return () => client.setConfig(previous);
	},
} satisfies Meta<typeof TemplateRouteHarness>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DirectLinkLoadsTemplate: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole("heading", { name: "Enterprise", level: 1 }),
		).toBeVisible();
		await expect(canvas.getByText("10000")).toBeVisible();
	},
};
export const ViewAndEditShareVisibleSurface: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const details = await canvas.findByRole("region", {
			name: "Template details",
		});
		await expect(details).toBeVisible();
		await expect(canvas.getByText("10000")).toBeVisible();
		await userEvent.click(
			canvas.getByRole("button", { name: "Edit template" }),
		);
		await expect(
			await canvas.findByRole("textbox", { name: "Name" }),
		).toHaveValue("Enterprise");
		await expect(
			canvas.getByRole("region", { name: "Template details" }),
		).toBeVisible();
		await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
		await expect(canvas.getByText("10000")).toBeVisible();
		await expect(
			canvas.getByRole("region", { name: "Template details" }),
		).toBeVisible();
	},
};
export const DirectEditSaveAndBack: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByRole("textbox", { name: "Name" });
		await userEvent.clear(name);
		await userEvent.type(name, "Enterprise Plus");
		await userEvent.click(
			canvas.getByRole("button", { name: "Save template" }),
		);
		await expect(
			await canvas.findByRole("heading", { name: "Enterprise Plus", level: 1 }),
		).toBeVisible();
		await userEvent.click(
			within(canvas.getByRole("navigation", { name: "Breadcrumb" })).getByRole(
				"link",
				{ name: "Templates" },
			),
		);
		await userEvent.click(
			await canvas.findByRole("button", {
				name: "Actions for Enterprise Plus",
			}),
		);
		await expect(
			await screen.findByRole("menuitem", { name: "View template" }),
		).toHaveAttribute("href", DETAIL_PATH);
		await userEvent.click(
			screen.getByRole("menuitem", { name: "Edit template" }),
		);
		await expect(
			await canvas.findByRole("textbox", { name: "Name" }),
		).toHaveValue("Enterprise Plus");
	},
};
export const MissingTemplate: Story = {
	parameters: { templateStatus: 404 },
	play: async ({ canvasElement }) => {
		await expect(
			await within(canvasElement).findByText("Template not found"),
		).toBeVisible();
	},
};
export const BackendFailureIsNotNotFound: Story = {
	parameters: { templateStatus: 500 },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("Couldn’t load this template"),
		).toBeVisible();
		await expect(
			canvas.queryByText("Template not found"),
		).not.toBeInTheDocument();
		await expect(
			canvas.getByRole("button", { name: "Try again" }),
		).toBeVisible();
	},
};
export const SearchMatchesTheDescription: Story = {
	args: { initialPath: ROUTE_PATHS.PRODUCT_LICENSE_TEMPLATES },
	parameters: { templateStatus: 200, searchableDescription: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole("button", { name: "Actions for Enterprise" }),
		).toBeVisible();
		await userEvent.type(
			canvas.getByPlaceholderText("Search templates"),
			"invoicing",
		);
		await waitFor(() =>
			expect(
				canvas.queryByRole("button", { name: "Actions for Enterprise" }),
			).not.toBeInTheDocument(),
		);
		await expect(
			canvas.getByRole("button", { name: "Actions for Starter" }),
		).toBeVisible();
	},
};

/** The template is read again when the person comes back to the tab. */
export const AFailedReloadKeepsTheEdit: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(
			await canvas.findByRole("textbox", { name: "Name" }),
			" Plus",
		);
		await failReads("/licensing/templates/ltm_test")();
		await expect(canvas.getByRole("textbox", { name: "Name" })).toHaveValue(
			"Enterprise Plus",
		);
	},
};
