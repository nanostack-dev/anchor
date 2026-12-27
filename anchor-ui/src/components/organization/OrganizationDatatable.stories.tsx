import { OrganizationStatus } from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import {
	STORY_ADMIN_EMAIL,
	type SuspensionBackendState,
	createSuspensionBackend,
	storyOrganization,
	storySuspension,
} from "@/lib/storybook/suspension-backend";
import {
	chooseTwo,
	openFilter,
	searchBoxOf,
} from "@/lib/storybook/table-filter";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { OrganizationDatatable } from "./OrganizationDatatable";

let backend = createSuspensionBackend(featureState());

function featureState(): SuspensionBackendState {
	return {
		users: [],
		organizations: [
			storyOrganization("org_acme", "Acme"),
			storyOrganization("org_globex", "Globex"),
		],
		members: {},
	};
}

const LONG_NAME = `${"Internationalisation and Localisation Working Group ".repeat(3)}Europe`;
const LONG_REASON =
	`${"Chargebacks on every invoice and a flood of signups from disposable domains; ".repeat(8)}`.slice(
		0,
		500,
	);

function worstCaseState(): SuspensionBackendState {
	return {
		users: [],
		organizations: [
			storyOrganization("org_long", LONG_NAME, {
				status: OrganizationStatus.ORGANIZATION_STATUS_SUSPENDED,
				suspension: storySuspension(LONG_REASON),
			}),
		],
		members: {},
		failingOrganizationIds: ["org_long"],
	};
}

const SUSPENSION_DIALOG = /^(Suspend|Reactivate) /;

const meta = {
	title: "Organization/OrganizationDatatable",
	component: OrganizationDatatable,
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
} satisfies Meta<typeof OrganizationDatatable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Suspending an organization asks for a reason, then the row shows Suspended with that reason, the platform user and the date. */
export const SuspendOrganization: Story = {
	beforeEach: () => {
		backend = createSuspensionBackend(featureState());
		return backend.install();
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const globexRow = within(
			await canvas.findByRole("row", { name: /Globex/ }),
		);
		await expect(globexRow.getByText("Active")).toBeVisible();

		await userEvent.click(
			await canvas.findByRole("button", { name: "Actions for Acme" }),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "Suspend organization" }),
		);
		const dialog = within(
			await screen.findByRole("dialog", { name: SUSPENSION_DIALOG }),
		);
		await expect(
			dialog.getByRole("heading", { name: "Suspend Acme" }),
		).toBeVisible();
		await expect(
			dialog.getByText(
				"This blocks every member and API key of the organization until it is reactivated.",
			),
		).toBeVisible();
		await userEvent.type(
			dialog.getByRole("textbox", { name: "Reason" }),
			"Chargebacks",
		);
		await userEvent.click(
			dialog.getByRole("button", { name: "Suspend organization" }),
		);
		await waitFor(() =>
			expect(
				screen.queryByRole("dialog", { name: SUSPENSION_DIALOG }),
			).not.toBeInTheDocument(),
		);
		const acmeRow = within(await canvas.findByRole("row", { name: /Acme/ }));
		await expect(await acmeRow.findByText("Suspended")).toBeVisible();
		await expect(acmeRow.getByText("Chargebacks")).toBeVisible();
		await expect(acmeRow.getByText(STORY_ADMIN_EMAIL)).toBeVisible();

		await userEvent.click(
			canvas.getByRole("button", { name: "Actions for Acme" }),
		);
		await expect(
			await screen.findByRole("menuitem", { name: "Reactivate organization" }),
		).toBeVisible();
		await userEvent.keyboard("{Escape}");
	},
};

/** A long name and a 500-character reason stay inside the row and the dialog; a failed reactivation keeps the dialog open with the error. */
export const WorstCase: Story = {
	beforeEach: () => {
		backend = createSuspensionBackend(worstCaseState());
		return backend.install();
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const row = within(
			await canvas.findByRole("row", { name: /Working Group/ }),
		);
		await expect(row.getByTitle(LONG_REASON)).toBeVisible();

		await userEvent.click(
			canvas.getByRole("button", { name: `Actions for ${LONG_NAME}` }),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "Reactivate organization" }),
		);
		const dialog = within(
			await screen.findByRole("dialog", { name: SUSPENSION_DIALOG }),
		);
		await expect(dialog.getByText(LONG_REASON)).toBeVisible();
		await userEvent.type(
			dialog.getByRole("textbox", { name: "Reason" }),
			"Paid the balance",
		);
		await userEvent.click(
			dialog.getByRole("button", { name: "Reactivate organization" }),
		);
		await expect(
			await dialog.findByText("Anchor is unavailable."),
		).toBeVisible();
		await expect(
			screen.getByRole("dialog", { name: SUSPENSION_DIALOG }),
		).toBeVisible();
	},
};

const wholeId = (index: number) => `org_${String(index).padStart(27, "0")}`;

/** The ID filter keeps offering IDs after a choice, names the organization of each, and finds one by name or by its whole ID. */
export const ASecondId: Story = {
	beforeEach: () => {
		backend = createSuspensionBackend({
			users: [],
			organizations: Array.from({ length: 130 }, (_, index) =>
				storyOrganization(
					wholeId(index + 1),
					`Customer ${String(index + 1).padStart(3, "0")}`,
				),
			),
			members: {},
		});
		return backend.install();
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("130 total");
		await chooseTwo(canvasElement, "ID", {
			first: wholeId(2),
			neighbour: wholeId(3),
			typed: "customer 13",
			second: wholeId(130),
		});
		await userEvent.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		const ids = await openFilter(canvasElement, "ID");
		await expect(
			ids.getByRole("checkbox", { name: wholeId(130) }),
		).toHaveAccessibleDescription("Customer 130");
		await userEvent.click(searchBoxOf(ids, "ID"));
		await userEvent.paste(wholeId(129));
		await userEvent.click(
			await ids.findByRole("checkbox", { name: wholeId(129) }),
		);
		await canvas.findByText("3 total");
		await userEvent.clear(searchBoxOf(ids, "ID"));
		await userEvent.type(searchBoxOf(ids, "ID"), "00128");
		await expect(await ids.findByText("No options found.")).toBeVisible();
		await expect(ids.getByText("Search by name or whole ID.")).toBeVisible();
	},
};
