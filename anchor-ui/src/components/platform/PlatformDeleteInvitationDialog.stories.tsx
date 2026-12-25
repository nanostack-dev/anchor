import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { StoryQuery } from "@/lib/storybook/story-query";

import { PlatformDeleteInvitationDialog } from "./PlatformDeleteInvitationDialog";

const meta = {
	title: "Platform/PlatformDeleteInvitationDialog",
	component: PlatformDeleteInvitationDialog,
	tags: ["autodocs"],
	args: {
		invitationId: "inv_2Nq8xKf3pLmR",
		open: true,
		onOpenChange: fn(),
	},
	decorators: [
		(Story) => (
			<StoryQuery>
				<Story />
			</StoryQuery>
		),
	],
} satisfies Meta<typeof PlatformDeleteInvitationDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The confirmation names the action and its consequence, and offers Cancel. */
export const Default: Story = {
	play: async () => {
		// Dialog content is portalled outside canvasElement.
		await expect(
			await screen.findByRole("heading", {
				name: "Delete this platform invitation?",
			}),
		).toBeInTheDocument();
		await expect(
			screen.getByText(/The invitation is deleted permanently/),
		).toBeInTheDocument();

		await expect(
			screen.getByRole("button", { name: "Delete" }),
		).toBeInTheDocument();

		await expect(
			screen.getByRole("button", { name: "Cancel" }),
		).toBeInTheDocument();
	},
};

/**
 * Cancelling is a real escape route, not just a visual one — it asks
 * the caller to close and deletes nothing.
 */
export const CancelDismisses: Story = {
	play: async ({ args }) => {
		await userEvent.click(
			await screen.findByRole("button", { name: "Cancel" }),
		);

		await waitFor(() => expect(args.onOpenChange).toHaveBeenCalledWith(false));
	},
};
