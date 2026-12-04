import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { StoryQuery } from "@/lib/storybook/story-query";

import { Button } from "@nanostackorg/design-system";
import { PlatformDeleteInvitationDialog } from "./PlatformDeleteInvitationDialog";

const meta = {
	title: "Platform/PlatformDeleteInvitationDialog",
	component: PlatformDeleteInvitationDialog,
	tags: ["autodocs"],
	args: {
		invitationId: "inv_2Nq8xKf3pLmR",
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

/** The row action is one button, with no button nested in it. */
export const Default: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		const trigger = canvas.getByRole("button", { name: "Delete invitation" });
		await expect(trigger).toBeInTheDocument();
		await expect(canvas.getAllByRole("button")).toHaveLength(1);
		await expect(trigger.querySelector("button")).toBeNull();
	},
};

/** The confirmation names the action and its consequence, and offers Cancel. */
export const OpensConfirmation: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await userEvent.click(
			canvas.getByRole("button", { name: "Delete invitation" }),
		);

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
 * Cancelling is a real escape route, not just a visual one — the dialog closes
 * and nothing is deleted.
 */
export const CancelDismisses: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await userEvent.click(
			canvas.getByRole("button", { name: "Delete invitation" }),
		);
		await userEvent.click(
			await screen.findByRole("button", { name: "Cancel" }),
		);

		await waitFor(async () => {
			await expect(
				screen.queryByRole("heading", {
					name: "Delete this platform invitation?",
				}),
			).not.toBeInTheDocument();
		});
	},
};

/** A caller-supplied trigger opens the dialog. */
export const CustomTrigger: Story = {
	args: {
		trigger: (
			<Button tone="critical" variant="outline">
				Revoke invite
			</Button>
		),
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		const trigger = canvas.getByRole("button", { name: "Revoke invite" });
		await expect(canvas.getAllByRole("button")).toHaveLength(1);

		await userEvent.click(trigger);
		await expect(
			await screen.findByRole("heading", {
				name: "Delete this platform invitation?",
			}),
		).toBeInTheDocument();
	},
};
