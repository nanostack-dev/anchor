import { client } from "@/client/client.gen";
import {
	type AccessBackend,
	DOCUMENT_PERMISSIONS,
	DOCUMENT_ROLES,
	DOCUMENT_TREE,
	LONG_NAME,
	type RecordedCall,
	STORY_PRODUCT_ID,
	mockAccessBackend,
	storyPermission,
	storyRole,
	storyType,
} from "@/lib/storybook/access-backend";
import { failReads } from "@/lib/storybook/fail-reads";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { ProductResourcePermissionDatatable } from "./ProductResourcePermissionDatatable";

let calls: RecordedCall[] = [];

const meta = {
	title: "Product/ProductResourcePermissionDatatable",
	component: ProductResourcePermissionDatatable,
	parameters: {
		layout: "padded",
		backend: {
			types: DOCUMENT_TREE,
			permissions: DOCUMENT_PERMISSIONS,
			roles: DOCUMENT_ROLES,
		} satisfies AccessBackend,
	},
	args: { productId: STORY_PRODUCT_ID },
	beforeEach: ({ parameters }) => {
		const backend = mockAccessBackend(parameters.backend as AccessBackend);
		calls = backend.calls;
		return backend.restore;
	},
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductResourcePermissionDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Each permission shows its scope and the roles that hold it, from one roles search for the whole page. */
export const ScopesAndRoles: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const holding = await canvas.findByLabelText(
			"Roles holding document:view: admin, project-admin, folder-viewer, document-viewer",
			{},
			{ timeout: 5000 },
		);
		await expect(within(holding).queryByText(/more$/)).toBeNull();
		await expect(canvas.getAllByText("Document").length).toBeGreaterThan(0);
		const roleSearches = calls.filter((call) =>
			call.path.endsWith("/roles/search"),
		);
		await expect(roleSearches).toHaveLength(1);
		await expect(
			(roleSearches[0].body.filter as { permissions: string[] }).permissions,
		).toHaveLength(DOCUMENT_PERMISSIONS.length);
	},
};

/** A permission no role holds says so. */
export const NoRoles: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: DOCUMENT_PERMISSIONS,
			roles: [],
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		await waitFor(() =>
			expect(within(canvasElement).getAllByText("No roles")).toHaveLength(
				DOCUMENT_PERMISSIONS.length,
			),
		);
	},
};

/** A filter that came in the URL narrows the search to that scope. */
export const FilteredByType: Story = {
	args: { resourceTypes: ["folder"] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("folder:view")).toBeVisible();
		await expect(canvas.queryByText("billing:read")).toBeNull();
	},
};

/** The Name filter keeps every name after a choice, so a person can choose a second one, also one that is on no page of the table yet. */
export const ASecondName: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: Array.from({ length: 130 }, (_, index) =>
				storyPermission(
					`report:action-${String(index + 1).padStart(3, "0")}`,
					"organization",
				),
			),
			roles: [],
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("130 total");
		const [filter] = canvas.getAllByRole("button", { name: "Name" });
		await userEvent.click(filter);
		const names = within(
			await screen.findByRole("dialog", { name: "Filter by name" }),
		);
		await userEvent.click(
			await names.findByRole("checkbox", { name: "report:action-002" }),
		);
		await canvas.findByText("1 total");
		await expect(
			names.getByRole("checkbox", { name: "report:action-003" }),
		).toBeVisible();
		await userEvent.type(
			names.getByRole("textbox", { name: "Search name options" }),
			"130",
		);
		await userEvent.click(
			await names.findByRole("checkbox", { name: "report:action-130" }),
		);
		await canvas.findByText("2 total");
		await expect(
			canvas.getByRole("button", {
				name: "Name: report:action-002, report:action-130",
			}),
		).toBeVisible();
	},
};

/** Names that did not load are not the same as none, and a person can ask again. */
export const NamesFail: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("folder:view");
		const { fetch: answer } = client.getConfig();
		failReads("/resource-permissions/search");
		const [filter] = canvas.getAllByRole("button", { name: "Name" });
		await userEvent.click(filter);
		const names = within(
			await screen.findByRole("dialog", { name: "Filter by name" }),
		);
		await expect(
			await names.findByText("The names did not load."),
		).toBeVisible();
		await expect(names.queryByText("No options found.")).toBeNull();
		client.setConfig({ fetch: answer });
		await userEvent.click(names.getByRole("button", { name: "Try again" }));
		await expect(
			await names.findByRole("checkbox", { name: "folder:view" }),
		).toBeVisible();
	},
};

/** A row's actions sit in one menu, and delete asks first instead of acting on the row. */
export const RowActions: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("folder:view");
		await userEvent.click(
			canvas.getByRole("button", { name: "Actions for folder:view" }),
		);
		const menu = await screen.findByRole("menu");
		await expect(
			within(menu)
				.getAllByRole("menuitem")
				.map((item) => item.textContent),
		).toEqual(["View permission", "Edit permission", "Delete permission"]);
		await userEvent.click(
			within(menu).getByRole("menuitem", { name: "Delete permission" }),
		);
		await expect(
			await screen.findByRole("alertdialog", {
				name: "Delete the permission folder:view?",
			}),
		).toBeVisible();
		await expect(canvasElement.querySelector("table")).not.toBeNull();
	},
};

/** Many long role names stay inside the column: five are listed, the rest counted. */
export const ManyLongRoles: Story = {
	parameters: {
		backend: {
			types: [
				storyType("organization", "Organization"),
				storyType("evidence", LONG_NAME),
			],
			permissions: [
				storyPermission(`evidence:${LONG_NAME.toLowerCase()}`, "evidence"),
			],
			roles: Array.from({ length: 25 }, (_, index) =>
				storyRole(`${LONG_NAME} ${index}`, "organization", [
					`evidence:${LONG_NAME.toLowerCase()}`,
				]),
			),
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("+20 more")).toBeVisible();
	},
};

export const RolesLoading: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: DOCUMENT_PERMISSIONS,
			roles: "pending",
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		await expect(
			(await within(canvasElement).findAllByText("Loading roles")).length,
		).toBe(DOCUMENT_PERMISSIONS.length);
	},
};

export const RolesFail: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: DOCUMENT_PERMISSIONS,
			roles: "fail",
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		await waitFor(() =>
			expect(
				within(canvasElement).getAllByText("Couldn't load roles"),
			).toHaveLength(DOCUMENT_PERMISSIONS.length),
		);
	},
};

export const Empty: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: [],
			roles: [],
		} satisfies AccessBackend,
	},
};

export const Loading: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: "pending",
			roles: [],
		} satisfies AccessBackend,
	},
};

export const AFailedReloadKeepsTheRoles: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const roles = /^Roles holding document:view: admin/;
		await canvas.findByLabelText(roles, {}, { timeout: 5000 });
		await failReads("/roles/search")();
		await expect(canvas.getByLabelText(roles)).toBeVisible();
	},
};
