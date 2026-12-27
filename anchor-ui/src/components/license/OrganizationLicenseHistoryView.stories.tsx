import {
	LicenseChangeType,
	type OrganizationLicenseChangeResponse,
} from "@/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { OrganizationLicenseHistoryView } from "./OrganizationLicenseHistoryView";

const minutesAgo = (minutes: number) =>
	new Date(Date.now() - minutes * 60_000).toISOString();

const base = {
	product_id: "prd_2ikcVW44U7UtqJHCOTqHuwkgrBb",
	organization_id: "org_2ikcVW44U7UtqJHCOTqHuwkgrBc",
	license_id: "lic_2ikcVW44U7UtqJHCOTqHuwkgrBd",
} as const;

const instantiated: OrganizationLicenseChangeResponse = {
	...base,
	id: "lchg_2ikcVW44U7UtqJHCOTqHuwkgrBe",
	type: LicenseChangeType.INSTANTIATED,
	template_id: "ltpl_2ikcVW44U7UtqJHCOTqHuwkgrBf",
	new_value: {
		flows: 500,
		sso: true,
		support_tier: "priority",
		region: "ca-central",
	},
	changed_at: minutesAgo(3 * 24 * 60),
};

const raisedFlows: OrganizationLicenseChangeResponse = {
	...base,
	id: "lchg_2ikcVW44U7UtqJHCOTqHuwkgrBg",
	type: LicenseChangeType.ADJUSTED,
	field: "flows",
	old_value: 500,
	new_value: 800,
	changed_at: minutesAgo(90),
};

const sameMomentSso: OrganizationLicenseChangeResponse = {
	...base,
	id: "lchg_2ikcVW44U7UtqJHCOTqHuwkgrBh",
	type: LicenseChangeType.ADJUSTED,
	field: "sso",
	old_value: true,
	new_value: false,
	changed_at: minutesAgo(20),
};

const sameMomentFlows: OrganizationLicenseChangeResponse = {
	...base,
	id: "lchg_2ikcVW44U7UtqJHCOTqHuwkgrBi",
	type: LicenseChangeType.ADJUSTED,
	field: "flows",
	old_value: 800,
	new_value: 900,
	changed_at: minutesAgo(20),
};

const meta = {
	title: "License/OrganizationLicenseHistoryView",
	component: OrganizationLicenseHistoryView,
	parameters: { layout: "padded" },
	args: {
		items: [],
		total: 0,
	},
} satisfies Meta<typeof OrganizationLicenseHistoryView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InstantiatedFromATemplate: Story = {
	args: {
		items: [instantiated],
		total: 1,
		templateName: () => "Enterprise",
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await expect(canvas.getByText("Put on Enterprise")).toBeVisible();
		await expect(canvas.getByText("500")).not.toBeVisible();
		await userEvent.click(canvas.getByText("4 starting values"));
		await expect(canvas.getByText("Flows")).toBeVisible();
		await expect(canvas.getByText("500")).toBeVisible();
		await expect(canvas.getByText("On")).toBeVisible();
	},
};

export const OneFieldMoved: Story = {
	args: { items: [raisedFlows, instantiated], total: 2 },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await expect(canvas.getAllByRole("listitem")[0]).toHaveTextContent(
			/Flows500800$/,
		);
	},
};

export const ATemplateUpdateKeepsAdjustments: Story = {
	args: {
		total: 1,
		templateName: (id: string) => ({ ltpl_pro: "Pro" })[id],
		items: [
			{
				...base,
				id: "lchg_synced",
				type: LicenseChangeType.TEMPLATE_SYNCED,
				template_id: "ltpl_pro",
				old_value: { flows: 800, sso: false, support_tier: "basic" },
				new_value: { flows: 800, sso: true, support_tier: "priority" },
				changed_at: "2026-08-16T10:30:00Z",
			},
		],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByText("Pro changed and this license followed"),
		).toBeVisible();
		await expect(canvas.getByText("On")).toBeVisible();
		await expect(canvas.getByText("priority")).toBeVisible();
		await expect(canvas.queryByText("Flows")).not.toBeInTheDocument();
	},
};

export const SeveralFieldsOneMoment: Story = {
	args: {
		items: [sameMomentFlows, sameMomentSso, instantiated],
		total: 3,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		const save = canvas.getAllByRole("listitem")[0];
		await expect(within(save).getByText("Flows")).toBeVisible();
		await expect(within(save).getByText("SSO")).toBeVisible();
		await expect(within(save).getByText("Off")).toBeVisible();
	},
};

export const AFieldGivenBackToItsTier: Story = {
	args: {
		total: 1,
		templateName: (id: string) => ({ ltpl_pro: "Pro" })[id],
		items: [
			{
				...base,
				id: "lchg_reset",
				type: LicenseChangeType.RESET,
				template_id: "ltpl_pro",
				field: "max_flows",
				old_value: 5000,
				new_value: 2000,
				changed_at: "2026-08-16T10:30:00Z",
			},
		],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText("5,000")).toBeVisible();
		await expect(canvas.getByText("2,000")).toBeVisible();
		await expect(canvas.getByText("follows Pro")).toBeVisible();
	},
};

export const EmptyHistory: Story = {
	args: { items: [], total: 0 },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await expect(canvas.getByText("No changes yet")).toBeVisible();
	},
};

export const LoadFailed: Story = {
	args: {
		items: [],
		total: 0,
		errorMessage: "Check your connection and try again.",
		onRetry: () => {},
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await expect(
			canvas.getByText("Couldn’t load license history"),
		).toBeVisible();
		await expect(
			canvas.getByRole("button", { name: "Try again" }),
		).toBeVisible();
	},
};

export const Loading: Story = {
	args: { items: [], total: 0, isLoading: true },
};

export const AMigrationNamesBothTiers: Story = {
	args: {
		total: 1,
		templateName: (id: string) =>
			({ ltpl_beta: "Early Access", ltpl_pro: "Pro" })[id],
		items: [
			{
				id: "lchg_migrated",
				product_id: "prd_1",
				organization_id: "org_1",
				license_id: "lic_1",
				type: LicenseChangeType.SET,
				template_id: "ltpl_pro",
				previous_template_id: "ltpl_beta",
				old_value: { max_flows: 50 },
				new_value: { max_flows: 500, sso: true },
				changed_at: "2026-08-16T10:30:00Z",
			},
		],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		// A tier move reads as one stamped moment, and names where it came from
		// as well as where it went — by name, never by identifier.
		await expect(
			canvas.getByText("Moved from Early Access to Pro"),
		).toBeVisible();
		await expect(canvas.queryByText(/ltpl_/)).toBeNull();
	},
};

export const AGrantNamesOnlyWhereItLanded: Story = {
	args: {
		total: 1,
		templateName: (id: string) => ({ ltpl_pro: "Pro" })[id],
		items: [
			{
				id: "lchg_granted",
				product_id: "prd_1",
				organization_id: "org_1",
				license_id: "lic_1",
				type: LicenseChangeType.SET,
				template_id: "ltpl_pro",
				new_value: { max_flows: 500, sso: true },
				changed_at: "2026-08-16T10:30:00Z",
			},
		],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		// Granted through the same route a move uses, but with no
		// previous_template_id there is nowhere to say it came from.
		await expect(canvas.getByText("Put on Pro")).toBeVisible();
		await expect(canvas.queryByText(/Moved from/)).toBeNull();
	},
};

/** While the names of the tiers load, or when they do not, no change shows an ID. */
export const TiersWithoutTheirNames: Story = {
	args: {
		total: 4,
		items: [
			{
				...raisedFlows,
				id: "lchg_reset",
				type: LicenseChangeType.RESET,
				template_id: "ltpl_pro",
				changed_at: minutesAgo(10),
			},
			{
				...raisedFlows,
				id: "lchg_synced",
				type: LicenseChangeType.TEMPLATE_SYNCED,
				field: undefined,
				template_id: "ltpl_pro",
				old_value: { flows: 500 },
				new_value: { flows: 800 },
				changed_at: minutesAgo(20),
			},
			{
				...raisedFlows,
				id: "lchg_moved",
				type: LicenseChangeType.SET,
				field: undefined,
				template_id: "ltpl_pro",
				previous_template_id: "ltpl_beta",
				old_value: { flows: 50 },
				new_value: { flows: 500 },
				changed_at: minutesAgo(30),
			},
			{ ...instantiated, changed_at: minutesAgo(40) },
		],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText("Moved to another tier")).toBeVisible();
		await expect(canvas.getByText("Put on a tier")).toBeVisible();
		await expect(
			canvas.getByText("The tier changed and this license followed"),
		).toBeVisible();
		await expect(canvas.queryByText(/ltpl_/)).toBeNull();
	},
};

export const OlderChangesFailedToLoad: Story = {
	args: {
		items: [raisedFlows, instantiated],
		total: 3,
		onLoadMore: fn(),
		loadMoreErrorMessage: "Couldn’t load older changes. Try again.",
	},
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);

		await expect(canvas.getByText("800")).toBeVisible();
		await expect(canvas.getByRole("alert")).toHaveTextContent(
			"Couldn’t load older changes. Try again.",
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Load older changes" }),
		);
		await expect(args.onLoadMore).toHaveBeenCalledOnce();
	},
};
