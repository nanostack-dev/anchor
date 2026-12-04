import {
	type AccessBackend,
	DOCUMENT_PERMISSIONS,
	DOCUMENT_ROLES,
	DOCUMENT_TREE,
	FIFTY_ONE_TYPES,
	LONG_NAME,
	type RecordedCall,
	STORY_PRODUCT_ID,
	mockAccessBackend,
	storyPermission,
	storyRole,
	storyType,
} from "@/lib/storybook/access-backend";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";

import { ProductRoleEditor } from "./ProductRoleEditor";

let calls: RecordedCall[] = [];

const meta = {
	title: "Product/ProductRoleEditor",
	component: ProductRoleEditor,
	parameters: {
		layout: "padded",
		backend: {
			types: DOCUMENT_TREE,
			permissions: DOCUMENT_PERMISSIONS,
			roles: DOCUMENT_ROLES,
		} satisfies AccessBackend,
	},
	args: {
		productId: STORY_PRODUCT_ID,
		mode: "create",
		onSaved: fn(),
		onCancel: fn(),
	},
	beforeEach: ({ parameters }) => {
		const backend = mockAccessBackend(parameters.backend as AccessBackend);
		calls = backend.calls;
		return backend.restore;
	},
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<div style={{ maxWidth: 760 }}>
						<Story />
					</div>
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductRoleEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

async function chooseScope(canvasElement: HTMLElement, name: string) {
	const canvas = within(canvasElement);
	const select = canvas.getByRole("combobox", { name: "Resource type" });
	await waitFor(() => expect(select).toBeEnabled());
	await userEvent.click(select);
	await userEvent.click(await screen.findByRole("option", { name }));
}

const submit = (canvasElement: HTMLElement, name: string) =>
	within(canvasElement).getByRole("button", { name });

/** The form starts with no scope, and can't create the role until the user names one. */
export const ScopeRequired: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const select = canvas.getByRole("combobox", { name: "Resource type" });
		await waitFor(() => expect(select).toBeEnabled());
		await expect(select).toHaveValue("");
		await expect(select).toHaveAttribute(
			"placeholder",
			"Choose a resource type",
		);
		await expect(submit(canvasElement, "Create role")).toBeDisabled();
		await chooseScope(canvasElement, "Folder");
		await expect(
			canvas.getByText("Not offered: Organization, Project.", { exact: false }),
		).toBeVisible();
		await waitFor(() =>
			expect(submit(canvasElement, "Create role")).toBeEnabled(),
		);
	},
};

/** A name is required: creating without one says so and sends nothing. */
export const NameRequired: Story = {
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await chooseScope(canvasElement, "Project");
		await waitFor(() =>
			expect(submit(canvasElement, "Create role")).toBeEnabled(),
		);
		await userEvent.click(submit(canvasElement, "Create role"));
		await expect(
			await canvas.findByText("Give the role a name of at least 2 characters."),
		).toBeVisible();
		await expect(args.onSaved).not.toHaveBeenCalled();
		await expect(
			calls.some(
				(call) => call.method === "POST" && call.path.endsWith("/roles"),
			),
		).toBe(false);
	},
};

/** Enter while searching or picking narrows the list; only the button creates the role. */
export const EnterDoesNotSubmit: Story = {
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await chooseScope(canvasElement, "Project");
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Name" }),
			"Release manager",
		);
		await waitFor(() =>
			expect(submit(canvasElement, "Create role")).toBeEnabled(),
		);
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Search permissions" }),
			"project{Enter}",
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Select all Project permissions" }),
		);
		await userEvent.type(
			canvas.getByRole("combobox", { name: "Resource type" }),
			"{Enter}",
		);
		await expect(args.onSaved).not.toHaveBeenCalled();
		await expect(
			calls.some(
				(call) => call.method === "POST" && call.path.endsWith("/roles"),
			),
		).toBe(false);
	},
};

/** Creating a project role sends its scope and only the permissions it may hold. */
export const CreatesScopedRole: Story = {
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await chooseScope(canvasElement, "Project");
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Name" }),
			"Release manager",
		);
		await userEvent.click(
			await canvas.findByRole("checkbox", { name: "project:manage" }),
		);
		await userEvent.click(
			canvas.getByRole("checkbox", { name: "document:view" }),
		);
		await userEvent.click(submit(canvasElement, "Create role"));
		await waitFor(() => expect(args.onSaved).toHaveBeenCalled());
		const created = calls.find(
			(call) => call.method === "POST" && call.path.endsWith("/roles"),
		);
		await expect(created?.body).toMatchObject({
			name: "Release manager",
			resource_type: "project",
			permissions: ["project:manage", "document:view"],
		});
		const search = calls.find((call) =>
			call.path.endsWith("/resource-permissions/search"),
		);
		await expect(search?.body.filter).toEqual({
			resource_types: ["project", "folder", "document"],
		});
	},
};

/** Editing keeps the scope fixed and offers the same filtered permissions. */
export const EditKeepsScope: Story = {
	args: {
		mode: "edit",
		existingRole: DOCUMENT_ROLES[3],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitFor(() =>
			expect(
				canvas.getByRole("textbox", { name: "Resource type" }),
			).toHaveValue("Folder"),
		);
		await expect(
			canvas.queryByRole("combobox", { name: "Resource type" }),
		).toBeNull();
		await expect(
			await canvas.findByRole("checkbox", { name: "folder:view" }),
		).toBeChecked();
		await expect(
			canvas.queryByRole("checkbox", { name: "project:manage" }),
		).toBeNull();
	},
};

/** Saving waits for the offered permissions, so an early click can't drop the role's grants. */
export const EditWaitsForPermissions: Story = {
	args: {
		mode: "edit",
		existingRole: DOCUMENT_ROLES[3],
	},
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: "pending",
			roles: DOCUMENT_ROLES,
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitFor(() =>
			expect(
				canvas.getByRole("textbox", { name: "Resource type" }),
			).toHaveValue("Folder"),
		);
		await expect(submit(canvasElement, "Save changes")).toBeDisabled();
	},
};

/** A refused create keeps the draft and says why. */
export const CreateRefused: Story = {
	parameters: {
		backend: {
			types: DOCUMENT_TREE,
			permissions: DOCUMENT_PERMISSIONS,
			roles: DOCUMENT_ROLES,
			saveStatus: 409,
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await chooseScope(canvasElement, "Document");
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Name" }),
			"viewer",
		);
		await waitFor(() =>
			expect(submit(canvasElement, "Create role")).toBeEnabled(),
		);
		await userEvent.click(submit(canvasElement, "Create role"));
		await expect(
			await canvas.findByText("A role with this name already exists."),
		).toBeVisible();
		await expect(canvas.getByRole("textbox", { name: "Name" })).toHaveValue(
			"viewer",
		);
		await expect(args.onSaved).not.toHaveBeenCalled();
	},
};

/** The largest catalog still lists every type in the scope picker, in tree order. */
export const FiftyOneTypes: Story = {
	parameters: {
		backend: {
			types: FIFTY_ONE_TYPES,
			permissions: [],
			roles: [],
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const select = within(canvasElement).getByRole("combobox", {
			name: "Resource type",
		});
		await waitFor(() => expect(select).toBeEnabled());
		await userEvent.click(select);
		const options = await screen.findAllByRole("option");
		await expect(options).toHaveLength(51);
		await expect(options[0]).toHaveTextContent("Organization");
		// The open list hides the rest of the form from assistive technology;
		// close it so the accessibility check reads the form, not the popup.
		await userEvent.keyboard("{Escape}");
		await waitFor(() =>
			expect(select).toHaveAttribute("aria-expanded", "false"),
		);
	},
};

/** While the types load, nothing can be chosen or created. */
export const TypesLoading: Story = {
	parameters: { backend: { types: "pending" } satisfies AccessBackend },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("combobox", { name: "Resource type" }),
		).toBeDisabled();
		await expect(submit(canvasElement, "Create role")).toBeDisabled();
	},
};

/** When the types fail to load, nothing is picked for the user and the role can't be created. */
export const TypesFail: Story = {
	parameters: { backend: { types: "fail" } satisfies AccessBackend },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole("button", { name: "Try again" }),
		).toBeVisible();
		await expect(submit(canvasElement, "Create role")).toBeDisabled();
	},
};

/** An Organization role with no permission is allowed: a member role often holds nothing. */
export const NoPermissions: Story = {
	args: {
		mode: "edit",
		existingRole: storyRole("member", "organization", []),
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitFor(() =>
			expect(submit(canvasElement, "Save changes")).toBeEnabled(),
		);
		await expect(
			canvas.getByText(/None\. Members holding this role/),
		).toBeVisible();
	},
};

/** Long type and permission names stay inside a phone-width form instead of widening the page. */
export const LongNamesOnPhone: Story = {
	parameters: {
		backend: {
			types: [
				storyType("organization", "Organization"),
				storyType("evidence", LONG_NAME),
			],
			permissions: [
				storyPermission(`evidence:${LONG_NAME.toLowerCase()}`, "evidence"),
			],
			roles: [],
		} satisfies AccessBackend,
	},
	decorators: [
		(Story) => (
			<div style={{ width: 358 }}>
				<Story />
			</div>
		),
	],
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await chooseScope(canvasElement, LONG_NAME);
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Name" }),
			"Auditor",
		);
		await userEvent.click(
			await canvas.findByRole("checkbox", {
				name: `evidence:${LONG_NAME.toLowerCase()}`,
			}),
		);
		await expect(canvas.getByRole("group", { name: "Summary" })).toBeVisible();
		await expect(submit(canvasElement, "Create role")).toBeVisible();
		const frame = canvasElement.firstElementChild as HTMLElement;
		await expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth + 1);
	},
};

/** In edit mode, types that fail to load offer one retry instead of loading forever. */
export const EditTypesFail: Story = {
	args: { mode: "edit", existingRole: DOCUMENT_ROLES[3] },
	parameters: {
		backend: {
			types: "fail",
			permissions: DOCUMENT_PERMISSIONS,
			roles: DOCUMENT_ROLES,
		} satisfies AccessBackend,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole("button", { name: "Try again" }),
		).toBeVisible();
		await expect(
			canvas.getByText("Couldn't load the resource types"),
		).toBeVisible();
		await expect(
			canvas.getAllByRole("button", { name: "Try again" }),
		).toHaveLength(1);
		await expect(submit(canvasElement, "Save changes")).toBeDisabled();
	},
};
