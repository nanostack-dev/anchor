import { type PlatformUserResponse, PlatformUserRole } from "@/client";
import { client } from "@/client/client.gen";
import { searchAnswer } from "@/lib/storybook/search-answer";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { chooseTwo, openFilter } from "@/lib/storybook/table-filter";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { PlatformUserDatatable } from "./PlatformUserDatatable";

function platformUser(
	id: string,
	email: string,
	role: PlatformUserRole,
): PlatformUserResponse {
	return {
		id,
		user_id: `user_${id}`,
		email,
		role,
		tenant_id: "ten_2Nq8xKf3pLmR",
		created_at: "2026-09-01T09:00:00Z",
		updated_at: "2026-09-01T09:00:00Z",
	};
}

function installPlatformUserBackend(users: PlatformUserResponse[]) {
	let stored = [...users];
	const previousConfig = client.getConfig();
	client.setConfig({
		baseUrl: window.location.origin,
		fetch: async (input) => {
			if (!(input instanceof Request)) throw new Error("Expected a Request");
			const path = new URL(input.url).pathname;
			if (path.endsWith("/platform-users/search"))
				return searchAnswer(stored, await input.json(), {
					text: (user) => [user.email],
					filters: { emails: (user) => user.email, roles: (user) => user.role },
				});
			const single = path.match(/\/platform-users\/([^/]+)$/);
			if (single && input.method === "DELETE") {
				stored = stored.filter((user) => user.id !== single[1]);
				return new Response(null, { status: 204 });
			}
			return Response.json(
				{ errors: [{ code: "NOT_FOUND", message: `No fake for ${path}` }] },
				{ status: 404 },
			);
		},
	});
	return () => {
		client.setConfig({
			...previousConfig,
			fetch: previousConfig.fetch ?? globalThis.fetch.bind(globalThis),
		});
	};
}

const meta = {
	title: "Platform/PlatformUserDatatable",
	component: PlatformUserDatatable,
	parameters: { layout: "padded" },
	beforeEach: () =>
		installPlatformUserBackend([
			platformUser("puser_owner", "owner@example.com", PlatformUserRole.OWNER),
			platformUser("puser_admin", "admin@example.com", PlatformUserRole.ADMIN),
		]),
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof PlatformUserDatatable>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The owner's row menu shows delete disabled and says why. */
export const OwnerCannotBeDeleted: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole("row", { name: /owner@example\.com/ }),
		).toHaveTextContent("Owner");
		await userEvent.click(
			canvas.getByRole("button", { name: "Actions for owner@example.com" }),
		);
		const item = await screen.findByRole("menuitem", {
			name: /^Delete platform user/,
		});
		await expect(item).toHaveAttribute("aria-disabled", "true");
		await expect(item).toHaveTextContent("The owner can't be deleted");
	},
};

/** An admin is deleted from the row menu after confirming. */
export const DeletingAnAdminRemovesItsRow: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			await canvas.findByRole("button", {
				name: "Actions for admin@example.com",
			}),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "Delete platform user" }),
		);
		await userEvent.click(
			within(await screen.findByRole("alertdialog")).getByRole("button", {
				name: "Delete platform user",
			}),
		);
		await waitFor(() =>
			expect(
				canvas.queryByRole("row", { name: /admin@example\.com/ }),
			).not.toBeInTheDocument(),
		);
		await expect(
			canvas.getByRole("row", { name: /owner@example\.com/ }),
		).toBeVisible();
	},
};

/** The Role filter offers every role, whatever the rows of the table hold, so a person can choose the second one. */
export const ASecondRole: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("2 total");
		const roles = await openFilter(canvasElement, "Role");
		await userEvent.click(roles.getByRole("checkbox", { name: "Owner" }));
		await canvas.findByText("1 total");
		await userEvent.click(roles.getByRole("checkbox", { name: "Admin" }));
		await canvas.findByText("2 total");
		await expect(
			canvas.getByRole("button", { name: "Role: Owner, Admin" }),
		).toBeVisible();
	},
};

/** The Email filter keeps offering emails after a choice, and finds one that is on no page yet. */
export const ASecondEmail: Story = {
	beforeEach: () =>
		installPlatformUserBackend(
			Array.from({ length: 130 }, (_, index) =>
				platformUser(
					`puser_${index + 1}`,
					`admin-${String(index + 1).padStart(3, "0")}@example.com`,
					PlatformUserRole.ADMIN,
				),
			),
		),
	play: async ({ canvasElement }) => {
		await within(canvasElement).findByText("130 total");
		await chooseTwo(canvasElement, "Email", {
			first: "admin-002@example.com",
			neighbour: "admin-003@example.com",
			typed: "ADMIN-13",
			second: "admin-130@example.com",
		});
	},
};
