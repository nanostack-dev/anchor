import { ProductUserStatus } from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import {
	STORY_ADMIN_EMAIL,
	type SuspensionBackendState,
	createSuspensionBackend,
	storyOrganization,
	storySuspension,
	storyUser,
} from "@/lib/storybook/suspension-backend";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { ProductUserDatatable } from "./ProductUserDatatable";

let backend = createSuspensionBackend(featureState());

function featureState(): SuspensionBackendState {
	return {
		users: [
			storyUser("pusr_ada", "ada@example.com", { name: "Ada Lovelace" }),
			storyUser("pusr_grace", "grace@example.com", {
				status: ProductUserStatus.SUSPENDED,
				suspension: storySuspension("Sent phishing webhooks to customers"),
			}),
			storyUser("pusr_alan", "alan@example.com"),
		],
		organizations: [
			storyOrganization("org_solo", "Ada's sandbox"),
			storyOrganization("org_team", "Analytical Engines"),
		],
		members: {
			org_solo: ["pusr_ada"],
			org_team: ["pusr_ada", "pusr_alan"],
		},
	};
}

const LONG_EMAIL = `${"very.long.local.part.".repeat(4)}name@${"subdomain.".repeat(3)}example.com`;
const LONG_REASON =
	`${"Repeated abuse of the webhook relay to flood third-party endpoints; ".repeat(8)}`.slice(
		0,
		500,
	);

function worstCaseState(): SuspensionBackendState {
	const organizations = Array.from({ length: 24 }, (_, index) =>
		storyOrganization(
			`org_${index}`,
			`${"Internationalisation and Localisation Working Group ".repeat(2)}${index + 1}`,
		),
	);
	return {
		users: [
			storyUser("pusr_long", LONG_EMAIL, {
				name: "Maximiliana Wilhelmina Alexandrovna Konstantinopoulou-Smythe",
			}),
			storyUser("pusr_reason", "reason@example.com", {
				status: ProductUserStatus.SUSPENDED,
				suspension: storySuspension(LONG_REASON),
			}),
		],
		organizations,
		members: Object.fromEntries(
			organizations.map((organization) => [organization.id, ["pusr_long"]]),
		),
		failingOrganizationIds: ["org_3", "org_7"],
	};
}

const SUSPENSION_DIALOG = /^(Suspend|Reactivate) /;

const meta = {
	title: "Product/ProductUserDatatable",
	component: ProductUserDatatable,
	parameters: { layout: "padded" },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<ProductProvider>
						<Story />
					</ProductProvider>
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof ProductUserDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

async function openRowAction(
	canvasElement: HTMLElement,
	email: string,
	action: string,
) {
	const canvas = within(canvasElement);
	await userEvent.click(
		await canvas.findByRole("button", { name: `Actions for ${email}` }),
	);
	await userEvent.click(await screen.findByRole("menuitem", { name: action }));
	return within(await screen.findByRole("dialog", { name: SUSPENSION_DIALOG }));
}

/** Suspending a user asks for a reason, also suspends the organization where the user is alone, and marks the row. */
export const SuspendUser: Story = {
	beforeEach: () => {
		backend = createSuspensionBackend(featureState());
		return backend.install();
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const dialog = await openRowAction(
			canvasElement,
			"ada@example.com",
			"Suspend user",
		);
		await expect(
			dialog.getByRole("heading", { name: "Suspend ada@example.com" }),
		).toBeVisible();
		await expect(
			dialog.getByText(
				"This signs the user out and blocks every request from them until they are reactivated.",
			),
		).toBeVisible();
		const solo = await dialog.findByRole("checkbox", { name: "Ada's sandbox" });
		await expect(solo).toBeChecked();
		await expect(
			dialog.queryByRole("checkbox", { name: "Analytical Engines" }),
		).not.toBeInTheDocument();

		await userEvent.click(dialog.getByRole("button", { name: "Suspend user" }));
		await expect(await dialog.findByText("Enter a reason.")).toBeVisible();
		await userEvent.type(
			dialog.getByRole("textbox", { name: "Reason" }),
			"   ",
		);
		await userEvent.click(dialog.getByRole("button", { name: "Suspend user" }));
		await expect(dialog.getByText("Enter a reason.")).toBeVisible();
		await expect(backend.changes).toHaveLength(0);

		await userEvent.type(
			dialog.getByRole("textbox", { name: "Reason" }),
			"Card testing",
		);
		await expect(dialog.getByText(/15 of 500 characters\.$/)).toBeVisible();
		await userEvent.click(dialog.getByRole("button", { name: "Suspend user" }));

		await waitFor(() =>
			expect(
				screen.queryByRole("dialog", { name: SUSPENSION_DIALOG }),
			).not.toBeInTheDocument(),
		);
		await expect(backend.changes.map((change) => change.path)).toEqual([
			`/v1/products/${backend.state.users[0].product_id}/product-users/pusr_ada/suspend`,
			`/v1/products/${backend.state.users[0].product_id}/organizations/org_solo/suspend`,
		]);
		await expect(backend.changes[0].reason).toBe("Card testing");
		const row = within(
			await canvas.findByRole("row", { name: /ada@example\.com/ }),
		);
		await expect(await row.findByText("Suspended")).toBeVisible();
		await expect(row.getByText("Card testing")).toBeVisible();
		await expect(row.getByText(STORY_ADMIN_EMAIL)).toBeVisible();
		await expect(await screen.findByText("User suspended")).toBeVisible();
	},
};

/** A suspended row shows why, by whom and when; reactivating shows that record and asks for a reason. */
export const ReactivateUser: Story = {
	beforeEach: () => {
		backend = createSuspensionBackend(featureState());
		return backend.install();
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const suspendedRow = within(
			await canvas.findByRole("row", { name: /grace@example\.com/ }),
		);
		await expect(suspendedRow.getByText("Suspended")).toBeVisible();
		await expect(
			suspendedRow.getByText("Sent phishing webhooks to customers"),
		).toBeVisible();
		const activeRow = within(
			canvas.getByRole("row", { name: /alan@example\.com/ }),
		);
		await expect(activeRow.getByText("Active")).toBeVisible();

		const dialog = await openRowAction(
			canvasElement,
			"grace@example.com",
			"Reactivate user",
		);
		await expect(
			dialog.getByText("Sent phishing webhooks to customers"),
		).toBeVisible();
		await expect(dialog.getByText(STORY_ADMIN_EMAIL)).toBeVisible();
		await userEvent.type(
			dialog.getByRole("textbox", { name: "Reason" }),
			"Appeal accepted",
		);
		await userEvent.click(
			dialog.getByRole("button", { name: "Reactivate user" }),
		);
		await waitFor(() =>
			expect(
				screen.queryByRole("dialog", { name: SUSPENSION_DIALOG }),
			).not.toBeInTheDocument(),
		);
		await waitFor(() =>
			expect(
				within(
					canvas.getByRole("row", { name: /grace@example\.com/ }),
				).getByText("Active"),
			).toBeVisible(),
		);
	},
};

/** Long names, a 500-character reason, two dozen organizations, and two organization calls that fail. */
export const WorstCase: Story = {
	beforeEach: () => {
		backend = createSuspensionBackend(worstCaseState());
		return backend.install();
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const reasonRow = within(
			await canvas.findByRole("row", { name: /reason@example\.com/ }),
		);
		await expect(reasonRow.getByTitle(LONG_REASON)).toBeVisible();

		const dialog = await openRowAction(
			canvasElement,
			LONG_EMAIL,
			"Suspend user",
		);
		await waitFor(() =>
			expect(dialog.getAllByRole("checkbox", { checked: true })).toHaveLength(
				24,
			),
		);
		await userEvent.click(dialog.getByRole("textbox", { name: "Reason" }));
		await userEvent.paste(`${LONG_REASON}overflow`);
		await expect(dialog.getByText(/500 of 500 characters\.$/)).toBeVisible();
		await userEvent.click(dialog.getByRole("button", { name: "Suspend user" }));

		const outcome = within(
			await waitFor(() => {
				const alert = dialog
					.getAllByRole("alert")
					.find((candidate) =>
						candidate.textContent?.includes("2 organizations not suspended"),
					);
				if (!alert) throw new Error("No partial outcome alert yet");
				return alert;
			}),
		);
		await expect(
			outcome.getByText(`${LONG_EMAIL} and 22 organizations are suspended.`),
		).toBeVisible();
		await expect(
			outcome.getAllByRole("listitem").map((item) => item.textContent),
		).toEqual([
			expect.stringContaining("Working Group 4: "),
			expect.stringContaining("Working Group 8: "),
		]);
		await expect(
			dialog.getByRole("checkbox", { name: /Working Group 1$/ }),
		).toHaveAttribute("aria-disabled", "true");

		backend.state.failingOrganizationIds = [];
		const changesBeforeRetry = backend.changes.length;
		await userEvent.click(
			dialog.getByRole("button", { name: "Retry 2 organizations" }),
		);
		await waitFor(() =>
			expect(
				screen.queryByRole("dialog", { name: SUSPENSION_DIALOG }),
			).not.toBeInTheDocument(),
		);
		await expect(
			backend.changes
				.slice(changesBeforeRetry)
				.map((change) => change.path.split("/").slice(-2).join("/")),
		).toEqual(["pusr_long/suspend", "org_3/suspend", "org_7/suspend"]);
	},
};

/** A failed organization keeps the dialog open: the alert names what changed and what failed, and the confirm button retries what failed. */
export const PartialFailure: Story = {
	beforeEach: () => {
		const state = featureState();
		state.organizations.push(storyOrganization("org_lab", "Ada's lab"));
		state.members.org_lab = ["pusr_ada"];
		state.failingOrganizationIds = ["org_lab"];
		backend = createSuspensionBackend(state);
		return backend.install();
	},
	play: async ({ canvasElement }) => {
		const dialog = await openRowAction(
			canvasElement,
			"ada@example.com",
			"Suspend user",
		);
		const reason = dialog.getByRole("textbox", { name: "Reason" });
		await waitFor(() => expect(reason).toHaveFocus());
		await waitFor(() =>
			expect(dialog.getAllByRole("checkbox", { checked: true })).toHaveLength(
				2,
			),
		);
		await userEvent.type(reason, "Card testing");
		await userEvent.click(dialog.getByRole("button", { name: "Suspend user" }));

		const outcome = within(
			await waitFor(() => {
				const alert = dialog
					.getAllByRole("alert")
					.find((candidate) =>
						candidate.textContent?.includes("1 organization not suspended"),
					);
				if (!alert) throw new Error("No partial outcome alert yet");
				return alert;
			}),
		);
		await expect(
			outcome.getByText("ada@example.com and 1 organization are suspended."),
		).toBeVisible();
		await expect(outcome.getByRole("listitem")).toHaveTextContent(
			/^Ada's lab: /,
		);
		await expect(
			dialog.getByRole("checkbox", { name: "Ada's sandbox" }),
		).toHaveAttribute("aria-disabled", "true");
		await expect(
			dialog.getByRole("button", { name: "Retry 1 organization" }),
		).toBeEnabled();
	},
};
