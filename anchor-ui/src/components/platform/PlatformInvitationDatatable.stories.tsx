import type { PlatformInvitationResponse } from "@/client";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { searchAnswer } from "@/lib/storybook/search-answer";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { chooseTwo } from "@/lib/storybook/table-filter";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn, within } from "storybook/test";

import { PlatformInvitationDatatable } from "./PlatformInvitationDatatable";

const INVITATIONS = Array.from(
	{ length: 130 },
	(_, index): PlatformInvitationResponse => ({
		id: `pinv_${index + 1}`,
		tenant_id: "ten_2Nq8xKf3pLmR",
		email: `invited-${String(index + 1).padStart(3, "0")}@example.com`,
		code: `code-${index + 1}`,
		created_at: "2026-09-01T09:00:00Z",
		updated_at: "2026-09-01T09:00:00Z",
	}),
);

const meta = {
	title: "Platform/PlatformInvitationDatatable",
	component: PlatformInvitationDatatable,
	parameters: { layout: "padded" },
	args: { createOpen: false, onCreateOpenChange: fn() },
	beforeEach: () =>
		installFakeFetch(async (request) =>
			searchAnswer(INVITATIONS, await request.json(), {
				text: (invitation) => [invitation.email],
				filters: { emails: (invitation) => invitation.email },
			}),
		),
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof PlatformInvitationDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Email filter keeps offering emails after a choice, and finds one that is on no page yet. */
export const ASecondEmail: Story = {
	play: async ({ canvasElement }) => {
		await within(canvasElement).findByText("130 total");
		await chooseTwo(canvasElement, "Email", {
			first: "invited-002@example.com",
			neighbour: "invited-003@example.com",
			typed: "INVITED-13",
			second: "invited-130@example.com",
		});
	},
};
