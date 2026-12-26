import {
	type LicenseFieldResponse,
	LicenseFieldType,
	type LicenseFieldUsageResponse,
	type LicenseTemplateValues,
	LicenseUsageStatus,
} from "@/client";
import { Text } from "@nanostackorg/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { OrganizationLicenseHeadroom } from "./OrganizationLicenseHeadroom";
import type { LicenseDraft } from "./license-draft";

const field = (
	name: string,
	type: LicenseFieldType,
	rules: LicenseFieldResponse["rules"] = {},
): LicenseFieldResponse => ({
	id: `lfld_${name}`,
	name,
	type,
	rules,
	created_at: "2026-08-16T10:30:00Z",
	updated_at: "2026-08-16T10:30:00Z",
});

const { LIMIT, NUMBER, BOOLEAN, ENUM, STRING } = LicenseFieldType;
const count = { min: 1, max: 100_000_000 };

const fields = [
	{
		...field("max_flows", LIMIT, count),
		description: "Flows an organization can keep, archived ones included.",
	},
	field("max_members", LIMIT, count),
	field("max_webhooks", LIMIT, count),
	field("max_schedules", LIMIT, count),
	field("max_cloud_executions_per_month", LIMIT, count),
	field("run_history_retention_days", NUMBER, { min: 1, max: 3650 }),
	field("max_inbox_size_mib", NUMBER, { min: 1, max: 1024 }),
	field("mcp_code_mode", BOOLEAN),
	field("sso", BOOLEAN),
	field("support_level", ENUM, { values: ["community", "priority"] }),
	field("allowed_regions", STRING, { min_length: 2 }),
];

const tierValues: LicenseTemplateValues = {
	max_flows: 2000,
	max_members: 10,
	max_webhooks: 200,
	max_schedules: 100,
	max_cloud_executions_per_month: 30_000,
	run_history_retention_days: 180,
	max_inbox_size_mib: 16,
	mcp_code_mode: false,
	sso: false,
	support_level: "community",
	allowed_regions: "ca-central,us-east",
};

const used = (limit: number, usage?: number): LicenseFieldUsageResponse => ({
	limit,
	usage,
	status:
		usage === undefined
			? LicenseUsageStatus.STALE
			: LicenseUsageStatus.WITHIN_LIMIT,
});

const meta = {
	title: "License/OrganizationLicenseHeadroom",
	component: OrganizationLicenseHeadroom,
	parameters: { layout: "padded" },
	args: {
		fields,
		tierName: "Beta",
		tierValues,
		values: {
			...tierValues,
			max_flows: 5000,
			max_members: 25,
			mcp_code_mode: true,
			run_history_retention_days: 365,
		},
		adjustedFields: [
			"max_flows",
			"max_members",
			"mcp_code_mode",
			"run_history_retention_days",
		],
		usage: {
			max_flows: used(5000, 4310),
			max_members: used(25, 25),
			max_webhooks: used(200, 212),
			max_schedules: used(100, 64),
			max_cloud_executions_per_month: used(30_000),
		},
		draft: {},
		onDraftChange: () => {},
		onSave: fn(),
		onOpenFieldChange: () => {},
	},
	render: (args) => {
		const [draft, setDraft] = useState<LicenseDraft>(args.draft);
		const [openField, setOpenField] = useState(args.openField);
		return (
			<OrganizationLicenseHeadroom
				{...args}
				draft={draft}
				onDraftChange={setDraft}
				openField={openField}
				onOpenFieldChange={setOpenField}
				renderHistory={(name, limit) => (
					<Text>
						History of {name} against {limit}
					</Text>
				)}
			/>
		);
	},
} satisfies Meta<typeof OrganizationLicenseHeadroom>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FullestLimitFirst: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const limits = canvas.getByRole("region", { name: "Limits" });
		await expect(
			within(limits)
				.getAllByRole("heading", { level: 3 })
				.map((heading) => heading.textContent),
		).toEqual([
			"Webhooks",
			"Members",
			"Flows",
			"Schedules",
			"Cloud executions per month",
		]);
		await expect(canvas.getByText("212 used, 12 over")).toBeVisible();
		await expect(canvas.getByText("25 used, none left")).toBeVisible();
		await expect(
			canvas.queryByRole("region", { name: "Unsaved changes" }),
		).not.toBeInTheDocument();
	},
};

export const ChangesSaveTogether: Story = {
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);
		const webhooks = canvas.getByRole("textbox", { name: "Webhooks limit" });
		await userEvent.clear(webhooks);
		await userEvent.type(webhooks, "1,000");
		await expect(canvas.getByText("212 used, 788 left")).toBeVisible();
		await userEvent.click(
			canvas.getByRole("button", { name: "Reset Flows to Beta" }),
		);
		await expect(canvas.getByText("4,310 used, 2,310 over")).toBeVisible();
		await expect(canvas.getByText("Will follow Beta")).toBeVisible();
		await userEvent.click(canvas.getByRole("switch", { name: "SSO" }));
		await userEvent.click(
			canvas.getByRole("button", { name: "Save 3 changes" }),
		);
		await expect(args.onSave).toHaveBeenCalledWith(
			{
				values: { max_webhooks: 1000, sso: true },
				reset_fields: ["max_flows"],
			},
			{
				values: { max_flows: 5000 },
				reset_fields: ["max_webhooks", "sso"],
			},
		);
	},
};

export const TheHandleMovesTheLimit: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const slider = canvas.getByRole("slider", { name: "Flows limit slider" });
		const box = canvas.getByRole("textbox", { name: "Flows limit" });
		fireEvent.input(slider, { target: { value: "8137" } });
		await expect(box).toHaveValue("8,150");
		slider.focus();
		await userEvent.keyboard("{ArrowRight}");
		await expect(box).toHaveValue("8,200");
		await expect(slider).toHaveAttribute("aria-valuetext", "8,200");
		await userEvent.click(canvas.getByRole("button", { name: "Discard" }));
		await expect(box).toHaveValue("5,000");
	},
};

export const AnInvalidNumberIsNotSent: Story = {
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);
		const members = canvas.getByRole("textbox", { name: "Members limit" });
		await userEvent.clear(members);
		await userEvent.type(members, "0");
		await expect(
			canvas.getByText("Enter a number from 1 to 100,000,000."),
		).toBeVisible();
		await userEvent.click(
			canvas.getByRole("button", { name: "Save 1 change" }),
		);
		await expect(args.onSave).not.toHaveBeenCalled();
		await expect(members).toHaveFocus();
	},
};

export const UsageHistoryOpensUnderItsLimit: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const toggle = canvas.getByRole("button", {
			name: "Usage history for Flows",
		});
		await userEvent.click(toggle);
		await expect(toggle).toHaveAttribute("aria-expanded", "true");
		await expect(
			canvas.getByText("History of max_flows against 5000"),
		).toBeVisible();
	},
};

export const NothingOverridden: Story = {
	args: {
		values: tierValues,
		adjustedFields: [],
		usage: { max_flows: used(2000, 3), max_members: used(10, 1) },
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByText("No limit is close to running out."),
		).toBeVisible();
		await expect(
			canvas.queryByRole("button", { name: /^Reset/ }),
		).not.toBeInTheDocument();
	},
};

export const NoUsageReportedYet: Story = {
	args: { usage: {} },
	play: async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByText("No usage has been reported yet."),
		).toBeVisible();
	},
};

export const ARefusedFieldTakesFocus: Story = {
	args: {
		draft: { allowed_regions: { kind: "set", value: "nowhere" } },
		fieldErrors: { allowed_regions: "Unknown region." },
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("textbox", { name: "Allowed regions" }),
		).toHaveFocus();
		await expect(canvas.getByText("Unknown region.")).toBeVisible();
	},
};

export const OnlyFieldsWithoutUsage: Story = {
	args: { fields: fields.slice(5) },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("region", { name: "License values" }),
		).toBeVisible();
		await expect(
			canvas.queryByRole("region", { name: "Limits" }),
		).not.toBeInTheDocument();
	},
};

const longName =
	"max_concurrent_cross_region_synthetic_browser_monitor_executions_per_workspace";
const unbreakable = `max_${"x".repeat(90)}`;

export const WorstCase: Story = {
	args: {
		tierName: "Enterprise annual, negotiated 2026 renewal (legacy pricing)",
		fields: [
			field(longName, LIMIT, { min: 0 }),
			field(unbreakable, LIMIT, { min: 0 }),
			field("z", LIMIT, { min: 0 }),
			field("not_in_tier", LIMIT, { min: 0 }),
			field("webhook_url", STRING, { max_length: 2048 }),
			field(`allow_${"y".repeat(80)}`, BOOLEAN),
			field("support_level", ENUM, {
				values: ["community", "priority with a named engineer and phone line"],
			}),
		],
		tierValues: {
			[longName]: 100_000_000,
			[unbreakable]: 1,
			z: 0,
			webhook_url: "https://example.test",
			support_level: "community",
		},
		values: {
			[longName]: 987_654_321,
			[unbreakable]: 900_000_000,
			z: 0,
			not_in_tier: 0.5,
			webhook_url: `https://example.test/${"very-long-path/".repeat(12)}`,
			[`allow_${"y".repeat(80)}`]: true,
			support_level: "priority with a named engineer and phone line",
		},
		adjustedFields: [longName, unbreakable, "webhook_url", "support_level"],
		usage: {
			[longName]: used(987_654_321, 1_234_567_890),
			[unbreakable]: used(900_000_000, 0),
			z: used(0, 0),
			not_in_tier: used(0.5, 0.25),
		},
		draft: {
			webhook_url: { kind: "reset" },
			[longName]: { kind: "set", value: 2_000_000_000 },
			support_level: { kind: "reset" },
			z: { kind: "set", value: "abc" },
			not_in_tier: { kind: "set", value: 7 },
		},
		errorMessage:
			"Another licensing update is in progress for this product. Please try again shortly.",
	},
	play: async ({ canvasElement }) => {
		await expect(within(canvasElement).getByText("and 1 more")).toBeVisible();
		await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
			window.innerWidth,
		);
	},
};
