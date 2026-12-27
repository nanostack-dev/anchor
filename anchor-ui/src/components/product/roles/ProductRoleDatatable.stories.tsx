import { client } from "@/client/client.gen";
import {
	type AccessBackend,
	DOCUMENT_ROLES,
	DOCUMENT_TREE,
	FIFTY_ONE_TYPES,
	LONG_NAME,
	STORY_PRODUCT_ID,
	mockAccessBackend,
	storyRole,
	storyType,
} from "@/lib/storybook/access-backend";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	expect,
	screen,
	spyOn,
	userEvent,
	waitFor,
	within,
} from "storybook/test";

import { ProductRoleDatatable } from "./ProductRoleDatatable";

const meta = {
	title: "Product/ProductRoleDatatable",
	component: ProductRoleDatatable,
	parameters: {
		layout: "padded",
		backend: {
			types: DOCUMENT_TREE,
			roles: DOCUMENT_ROLES,
		} satisfies AccessBackend,
	},
	args: { productId: STORY_PRODUCT_ID },
	beforeEach: ({ parameters }) =>
		mockAccessBackend(parameters.backend as AccessBackend).restore,
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductRoleDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

const rowOf = (canvasElement: HTMLElement, name: string) =>
	within(canvasElement)
		.getAllByRole("row")
		.find(
			(row) => within(row).queryAllByText(name, { exact: true }).length > 0,
		) as HTMLElement;

async function openNameFilter(canvasElement: HTMLElement) {
	const [filter] = await within(canvasElement).findAllByRole("button", {
		name: /^Name/,
	});
	await userEvent.click(filter);
	return within(await screen.findByRole("dialog", { name: "Filter by name" }));
}

/** Each role shows its scope and how many permissions it holds. */
export const Scopes: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findAllByText("project-admin");
		await waitFor(() =>
			expect(
				within(rowOf(canvasElement, "project-admin")).getByText("Project"),
			).toBeVisible(),
		);
		await expect(
			within(rowOf(canvasElement, "project-admin")).getByRole("cell", {
				name: "5",
			}),
		).toBeVisible();
	},
};

/** A row's actions sit in one menu: view, edit and copy, then delete after a separator, which asks first and closes once the role is deleted. */
export const RowActions: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findAllByText("project-admin");
		await userEvent.click(
			canvas.getByRole("button", { name: "Actions for project-admin" }),
		);
		const menu = await screen.findByRole("menu");
		await expect(
			within(menu)
				.getAllByRole("menuitem")
				.map((item) => item.textContent),
		).toEqual(["View role", "Edit role", "Copy ID", "Delete role"]);
		const role = DOCUMENT_ROLES.find((each) => each.name === "project-admin");
		await expect(
			within(menu).getByRole("menuitem", { name: "View role" }),
		).toHaveAttribute("href", `/products/resources/roles/${role?.id}`);
		await userEvent.click(
			within(menu).getByRole("menuitem", { name: "Delete role" }),
		);
		const dialog = await screen.findByRole("alertdialog", {
			name: "Delete the role project-admin?",
		});
		await expect(dialog).toBeVisible();
		await expect(canvasElement.querySelector("table")).not.toBeNull();
		await userEvent.click(
			within(dialog).getByRole("button", { name: "Delete role" }),
		);
		await waitFor(() =>
			expect(
				screen.queryByRole("alertdialog", {
					name: "Delete the role project-admin?",
				}),
			).toBeNull(),
		);
		await expect(await screen.findByText("Role deleted")).toBeVisible();
	},
};

async function copyRoleId(canvasElement: HTMLElement) {
	await userEvent.click(
		await within(canvasElement).findByRole("button", {
			name: "Actions for project-admin",
		}),
	);
	await userEvent.click(
		await screen.findByRole("menuitem", { name: "Copy ID" }),
	);
}

/** The notice says "copied" only for an ID that the browser copied. */
export const CopyId: Story = {
	play: async ({ canvasElement }) => {
		const writeText = spyOn(navigator.clipboard, "writeText");
		writeText.mockRejectedValueOnce(
			new DOMException("Refused", "NotAllowedError"),
		);
		await copyRoleId(canvasElement);
		await expect(
			await screen.findByText("The ID was not copied"),
		).toBeVisible();
		await expect(screen.queryByText("ID copied")).toBeNull();

		writeText.mockResolvedValueOnce();
		await copyRoleId(canvasElement);
		await expect(await screen.findByText("ID copied")).toBeVisible();
		await expect(writeText).toHaveBeenLastCalledWith(
			DOCUMENT_ROLES.find((role) => role.name === "project-admin")?.id,
		);
	},
};

/** A filter that came in the URL narrows the search to that scope. */
export const FilteredByType: Story = {
	args: { resourceTypes: ["folder"] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			(await canvas.findAllByText("folder-viewer"))[0],
		).toBeVisible();
		await expect(canvas.queryByText("project-admin")).toBeNull();
	},
};

/** The Name filter keeps every name after a choice, so a person can choose a second one, also one that is on no page of the table yet. */
export const ASecondName: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			roles: Array.from({ length: 130 }, (_, index) =>
				storyRole(
					`role-${String(index + 1).padStart(3, "0")}`,
					"organization",
					[],
				),
			),
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("130 total");
		const names = await openNameFilter(canvasElement);
		await userEvent.click(
			await names.findByRole("checkbox", { name: "role-002" }),
		);
		await canvas.findByText("1 total");
		await expect(
			names.getByRole("checkbox", { name: "role-003" }),
		).toBeVisible();
		await expect(
			names.getByText("Showing 100 of 130. Search to find the others."),
		).toBeVisible();
		await userEvent.type(
			names.getByRole("textbox", { name: "Search name options" }),
			"ROLE-13",
		);
		await userEvent.click(
			await names.findByRole("checkbox", { name: "role-130" }),
		);
		await canvas.findByText("2 total");
		await expect(rowOf(canvasElement, "role-002")).toBeVisible();
		await expect(rowOf(canvasElement, "role-130")).toBeVisible();
		await expect(
			canvas.getByRole("button", { name: "Name: role-002, role-130" }),
		).toBeVisible();
	},
};

/** The search box is there before the names, so a person can type as soon as the filter opens. */
export const TypingBeforeTheNames: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("5 total");
		const { fetch: answer } = client.getConfig();
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		client.setConfig({
			fetch: async (...request) => {
				await held;
				return (answer ?? fetch)(...request);
			},
		});
		const names = await openNameFilter(canvasElement);
		await expect(names.getByText("Loading options…")).toBeVisible();
		await waitFor(() =>
			expect(
				names.getByRole("textbox", { name: "Search name options" }),
			).toHaveFocus(),
		);
		await userEvent.keyboard("project");
		release();
		await names.findByRole("checkbox", { name: "project-admin" });
		await expect(names.getAllByRole("checkbox")).toHaveLength(1);
		await expect(
			names.getByRole("textbox", { name: "Search name options" }),
		).toHaveValue("project");
	},
};

/** The Name filter offers the names that the search and the type filter leave, and keeps a chosen one so it can be cleared. */
export const NamesFollowTheOtherFilters: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("5 total");
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Search roles" }),
			"viewer",
		);
		await canvas.findByText("2 total");
		let names = await openNameFilter(canvasElement);
		await names.findByRole("checkbox", { name: "document-viewer" });
		await expect(names.getAllByRole("checkbox")).toHaveLength(2);
		await userEvent.click(
			names.getByRole("checkbox", { name: "folder-viewer" }),
		);
		await userEvent.keyboard("{Escape}");
		await userEvent.clear(
			canvas.getByRole("textbox", { name: "Search roles" }),
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Resource type" }),
		);
		await userEvent.click(
			await screen.findByRole("checkbox", { name: "Project" }),
		);
		await userEvent.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		names = await openNameFilter(canvasElement);
		await names.findByRole("checkbox", { name: "project-admin" });
		await expect(names.getAllByRole("checkbox")).toHaveLength(2);
		await expect(
			names.getByRole("checkbox", { name: "folder-viewer" }),
		).toBeChecked();
	},
};

/** The resource type filter lists every type in tree order, even fifty-one of them. */
export const FiftyOneTypeFilter: Story = {
	parameters: {
		backend: {
			types: FIFTY_ONE_TYPES,
			roles: [storyRole("Auditor", "type_49", [])],
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitFor(() =>
			expect(
				within(rowOf(canvasElement, "Auditor")).getByText(
					"Resource type number 49",
				),
			).toBeVisible(),
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Resource type" }),
		);
		const options = within(
			await screen.findByRole("dialog", { name: "Filter by resource type" }),
		).getAllByRole("checkbox");
		await expect(options[0]).toHaveAccessibleName("Organization");
		await expect(options.length).toBeGreaterThanOrEqual(51);
	},
};

/** Long role and scope names wrap inside their column. */
export const LongNames: Story = {
	parameters: {
		backend: {
			types: [
				storyType("organization", "Organization"),
				storyType("evidence", LONG_NAME),
			],
			roles: [storyRole(LONG_NAME, "evidence", ["evidence:read"])],
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const [name] = await within(canvasElement).findAllByText(LONG_NAME, {
			selector: "span",
		});
		await expect(name.getBoundingClientRect().width).toBeLessThanOrEqual(256);
	},
};

export const Empty: Story = {
	parameters: {
		backend: { types: DOCUMENT_TREE, roles: [] } satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		await expect(
			await within(canvasElement).findByText("No roles yet"),
		).toBeVisible();
	},
};

export const Loading: Story = {
	parameters: {
		backend: { types: DOCUMENT_TREE, roles: "pending" } satisfies AccessBackend,
	},
};

export const LoadFails: Story = {
	parameters: {
		backend: { types: DOCUMENT_TREE, roles: "fail" } satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		await expect(
			await within(canvasElement).findByRole("button", {
				name: /Try again|Retry/,
			}),
		).toBeVisible();
	},
};
