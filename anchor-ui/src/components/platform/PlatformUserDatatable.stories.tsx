import { type PlatformUserResponse, PlatformUserRole } from "@/client";
import { client } from "@/client/client.gen";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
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
				return Response.json({
					items: stored,
					total: stored.length,
					count: stored.length,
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
