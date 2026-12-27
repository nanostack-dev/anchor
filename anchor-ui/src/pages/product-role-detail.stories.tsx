import { type ProductRoleResponse, ProductRoleType } from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import {
	mockAccessBackend,
	storyPermission,
	storyType,
} from "@/lib/storybook/access-backend";
import { failReads } from "@/lib/storybook/fail-reads";
import { holdReads } from "@/lib/storybook/hold-reads";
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
import ProductRoleDetailPage from "./product-role-detail";
import ProductRolesPage from "./product-roles";

const ROLE: ProductRoleResponse = {
	id: "role_test",
	product_id: "prd_2Nq8xKf3pLmR",
	name: "Editor",
	description: "Edit customer invoices",
	resource_type: "organization",
	type: ProductRoleType.MANAGED,
	organization_id: null,
	permissions: [
		{
			product_id: "prd_test",
			product_role_id: "role_test",
			permission_name: "invoices:read",
		},
	],
	created_at: "2026-07-14T09:12:00Z",
	updated_at: "2026-07-14T09:12:00Z",
};
const LIST_PATH = ROUTE_PATHS.PRODUCT_ROLES;
const DETAIL_PATH = "/products/resources/roles/role_test";

function RoleRouteHarness({ initialPath }: { initialPath: string }) {
	const [queryClient] = useState(
		() =>
			new QueryClient({
				defaultOptions: { queries: { retry: false, retryDelay: 0 } },
			}),
	);
	const [router] = useState(() => {
		const root = createRootRoute({
			component: () => (
				<ProductProvider>
					<Outlet />
				</ProductProvider>
			),
		});
		const list = createRoute({
			getParentRoute: () => root,
			path: LIST_PATH,
			component: () => <ProductRolesPage />,
		});
		const detail = createRoute({
			getParentRoute: () => root,
			path: ROUTE_PATHS.PRODUCT_ROLE_DETAIL,
			validateSearch: (search: Record<string, unknown>) => ({
				edit: search.edit === true || search.edit === "true",
			}),
			component: () => {
				const { roleId } = detail.useParams();
				const { edit } = detail.useSearch();
				return <ProductRoleDetailPage roleId={roleId} editing={!!edit} />;
			},
		});
		return createRouter({
			routeTree: root.addChildren([list, detail]),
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
	title: "Product/RolePages",
	component: RoleRouteHarness,
	args: { initialPath: LIST_PATH },
	parameters: { layout: "fullscreen", saveStatus: 200 },
	beforeEach: ({ parameters }) =>
		mockAccessBackend({
			types: [storyType("organization", "Organization")],
			roles: [ROLE],
			permissions: [
				storyPermission("invoices:read", "organization", "Read invoices"),
			],
			saveStatus: parameters.saveStatus,
		}).restore,
} satisfies Meta<typeof RoleRouteHarness>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RowAndActionsNavigate: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(await canvas.findByText("Editor"));
		await expect(
			await canvas.findByRole("heading", { name: "Edit Editor", level: 1 }),
		).toBeVisible();
		await userEvent.click(
			within(canvas.getByRole("group", { name: "Form actions" })).getByRole(
				"button",
				{ name: "Cancel" },
			),
		);
		await expect(
			await canvas.findByRole("heading", { name: "Editor", level: 1 }),
		).toBeVisible();
		await userEvent.click(
			within(canvas.getByRole("navigation", { name: "Breadcrumb" })).getByRole(
				"link",
				{ name: "Roles" },
			),
		);
		await expect(
			await canvas.findByRole("link", { name: "Create role" }),
		).toHaveAttribute("href", "/products/resources/roles/new");
		await userEvent.click(
			await canvas.findByRole("button", { name: "Actions for Editor" }),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "View role" }),
		);
		await expect(
			await canvas.findByRole("heading", { name: "Editor", level: 1 }),
		).toBeVisible();
		await userEvent.click(canvas.getByRole("link", { name: "Edit role" }));
		await expect(
			await canvas.findByRole("heading", { name: "Edit Editor", level: 1 }),
		).toBeVisible();
	},
};

export const Edit: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
};

async function waitUntilSavable(canvasElement: HTMLElement) {
	const save = await within(canvasElement).findByRole("button", {
		name: "Save changes",
	});
	await waitFor(() => expect(save).toBeEnabled());
}

export const SaveReturnsToView: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByRole("textbox", { name: "Name" });
		await userEvent.clear(name);
		await userEvent.type(name, "Senior Editor");
		await waitUntilSavable(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Save changes" }));
		await waitFor(() =>
			expect(
				canvas.getByRole("heading", { name: "Senior Editor", level: 1 }),
			).toBeVisible(),
		);
		await expect(canvas.getByText("invoices:read")).toBeVisible();
	},
};

/** Edit opens on the saved role even when the role is still being read again. */
export const ASaveShowsBeforeTheReload: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByRole("textbox", { name: "Name" });
		await userEvent.clear(name);
		await userEvent.type(name, "Senior Editor");
		await waitUntilSavable(canvasElement);
		holdReads(`/${ROLE.id}`);
		await userEvent.click(canvas.getByRole("button", { name: "Save changes" }));
		await userEvent.click(
			await canvas.findByRole("link", { name: "Edit role" }),
		);
		await expect(
			await canvas.findByRole("textbox", { name: "Name" }),
		).toHaveValue("Senior Editor");
	},
};

export const FailedSaveKeepsDraft: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
	parameters: { saveStatus: 500 },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByRole("textbox", { name: "Name" });
		await userEvent.clear(name);
		await userEvent.type(name, "Unsent Editor");
		await waitUntilSavable(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Save changes" }));
		await expect(await canvas.findByRole("alert")).toBeVisible();
		await expect(
			canvas.getByRole("heading", { name: "Edit Editor", level: 1 }),
		).toBeVisible();
		await expect(canvas.getByRole("textbox", { name: "Name" })).toHaveValue(
			"Unsent Editor",
		);
		await expect(
			within(canvas.getByRole("group", { name: "Summary" })).getByText(
				"Unsent Editor",
			),
		).toBeVisible();
	},
};

/** The role is read again when the person comes back to the tab. */
export const AFailedReloadKeepsTheEdit: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(
			await canvas.findByRole("textbox", { name: "Name" }),
			" in chief",
		);
		await failReads(`/${ROLE.id}`)();
		await expect(canvas.getByRole("textbox", { name: "Name" })).toHaveValue(
			"Editor in chief",
		);
	},
};

export const AFailedReloadKeepsThePermissions: Story = {
	args: { initialPath: `${DETAIL_PATH}?edit=true` },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitUntilSavable(canvasElement);
		await failReads("/resource-permissions/search")();
		await expect(
			canvas.getByRole("checkbox", { name: /invoices:read/ }),
		).toBeChecked();
		await expect(
			canvas.getByRole("button", { name: "Save changes" }),
		).toBeEnabled();
	},
};
