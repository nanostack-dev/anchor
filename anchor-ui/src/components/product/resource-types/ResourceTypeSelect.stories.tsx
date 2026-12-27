import type { ProductResourceTypeResponse } from "@/client";
import { client } from "@/client/client.gen";
import { failReads } from "@/lib/storybook/fail-reads";
import { StoryQuery } from "@/lib/storybook/story-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { ResourceTypeSelect } from "./ResourceTypeSelect";
import { PRODUCT_ID, resourceType } from "./check-access.fixtures";

const ORGANIZATION = resourceType("organization", "Organization", []);

type Reply = ProductResourceTypeResponse[] | "fail" | "pending";

function mockResourceTypes(reply: Reply) {
	const previousConfig = client.getConfig();
	client.setConfig({
		baseUrl: window.location.origin,
		fetch: async () => {
			if (reply === "pending") return new Promise<Response>(() => {});
			if (reply === "fail") {
				return Response.json(
					{ errors: [{ code: "UNEXPECTED_ERROR", message: "Unavailable" }] },
					{ status: 500 },
				);
			}
			return Response.json({
				items: reply,
				total: reply.length,
				count: reply.length,
			});
		},
	});
	return () =>
		client.setConfig({
			...previousConfig,
			fetch: previousConfig.fetch ?? globalThis.fetch.bind(globalThis),
		});
}

function Harness({
	disabled,
	initial = "",
}: { disabled?: boolean; initial?: string }) {
	const [value, setValue] = useState(initial);
	return (
		<div style={{ width: 320 }}>
			<label htmlFor="resource-type">Resource type</label>
			<ResourceTypeSelect
				id="resource-type"
				productId={PRODUCT_ID}
				value={value}
				onChange={setValue}
				disabled={disabled}
			/>
			<output aria-label="Selected type">{value}</output>
		</div>
	);
}

const meta = {
	title: "Product/ResourceTypeSelect",
	component: Harness,
	beforeEach: () => mockResourceTypes([ORGANIZATION]),
	decorators: [
		(Story) => (
			<StoryQuery>
				<Story />
			</StoryQuery>
		),
	],
} satisfies Meta<typeof Harness>;

export default meta;

type Story = StoryObj<typeof meta>;

async function trigger(canvasElement: HTMLElement) {
	const combobox = within(canvasElement).getByRole("combobox", {
		name: "Resource type",
	});
	await waitFor(() => expect(combobox).toBeEnabled());
	return combobox;
}

/** The open list has a name too, here from `aria-label`: axe skips a list that a combobox controls. */
export const TheListHasAName: Story = {
	play: async ({ canvasElement }) => {
		await userEvent.click(await trigger(canvasElement));
		await expect(await screen.findByRole("listbox")).toHaveAccessibleName(
			"Resource type",
		);
	},
};

/** Nothing is chosen until the user names a scope; a product that declared no types offers only the built-in root. */
export const OrganizationOnly: Story = {
	play: async ({ canvasElement }) => {
		const combobox = await trigger(canvasElement);
		await expect(combobox).toHaveValue("");
		await expect(combobox).toHaveAttribute(
			"placeholder",
			"Choose a resource type",
		);
		await userEvent.click(combobox);
		const options = await screen.findAllByRole("option");
		await expect(options.map((option) => option.textContent)).toEqual([
			"Organization",
		]);
	},
};

/** Choosing a type reports its slug, not its display name, and reopening still offers every type. */
export const ChoosesBySlug: Story = {
	beforeEach: () =>
		mockResourceTypes([
			ORGANIZATION,
			resourceType("project", "Project"),
			resourceType("folder", "Folder", ["project"]),
		]),
	play: async ({ canvasElement }) => {
		await userEvent.click(await trigger(canvasElement));
		await userEvent.click(
			await screen.findByRole("option", { name: "Folder" }),
		);
		await expect(
			within(canvasElement).getByRole("status", { name: "Selected type" }),
		).toHaveTextContent("folder");
		await userEvent.click(await trigger(canvasElement));
		await expect(await screen.findAllByRole("option")).toHaveLength(3);
	},
};

/** Clearing the field clears the choice too, so the field never shows less than what is reported. */
export const ClearingClearsTheChoice: Story = {
	beforeEach: () =>
		mockResourceTypes([ORGANIZATION, resourceType("project", "Project")]),
	play: async ({ canvasElement }) => {
		const combobox = await trigger(canvasElement);
		await userEvent.click(combobox);
		await userEvent.click(
			await screen.findByRole("option", { name: "Project" }),
		);
		await userEvent.clear(combobox);
		await userEvent.tab();
		await expect(combobox).toHaveValue("");
		await waitFor(() =>
			expect(
				within(canvasElement).getByRole("status", { name: "Selected type" })
					.textContent,
			).toBe(""),
		);
	},
};

/** Types are offered in tree order: Organization, then each level from the top. */
export const TreeOrder: Story = {
	beforeEach: () =>
		mockResourceTypes([
			resourceType("document", "Document", ["folder"]),
			resourceType("folder", "Folder", ["project"]),
			ORGANIZATION,
			resourceType("project", "Project"),
		]),
	play: async ({ canvasElement }) => {
		await userEvent.click(await trigger(canvasElement));
		const options = await screen.findAllByRole("option");
		await expect(options.map((option) => option.textContent)).toEqual([
			"Organization",
			"Project",
			"Folder",
			"Document",
		]);
	},
};

/** The largest tree a product may declare: fifty types and the root. */
export const FiftyOneTypes: Story = {
	beforeEach: () =>
		mockResourceTypes([
			ORGANIZATION,
			...Array.from({ length: 50 }, (_, index) =>
				resourceType(`type_${index}`, `Resource type number ${index}`),
			),
		]),
	play: async ({ canvasElement }) => {
		await userEvent.click(await trigger(canvasElement));
		await expect(await screen.findAllByRole("option")).toHaveLength(51);
	},
};

/** A long unbroken name stays inside the field instead of widening it. */
export const LongName: Story = {
	beforeEach: () =>
		mockResourceTypes([
			ORGANIZATION,
			resourceType(
				"evidence",
				"RegulatoryComplianceEvidenceBundleWithAttachmentsAndSignatures",
			),
		]),
	play: async ({ canvasElement }) => {
		await userEvent.click(await trigger(canvasElement));
		await userEvent.click(
			await screen.findByRole("option", {
				name: "RegulatoryComplianceEvidenceBundleWithAttachmentsAndSignatures",
			}),
		);
		const combobox = await trigger(canvasElement);
		await expect(combobox).toHaveValue(
			"RegulatoryComplianceEvidenceBundleWithAttachmentsAndSignatures",
		);
		const frame = canvasElement.firstElementChild as HTMLElement;
		await expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth + 1);
	},
};

/** While the types load, the field can't be changed. */
export const Loading: Story = {
	beforeEach: () => mockResourceTypes("pending"),
	play: async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByRole("combobox", { name: "Resource type" }),
		).toBeDisabled();
	},
};

/** When the types can't load, nothing is picked for the user: the field stays closed and offers a retry. */
export const LoadFails: Story = {
	beforeEach: () => mockResourceTypes("fail"),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole("button", { name: "Try again" }),
		).toBeVisible();
		await expect(
			canvas.getByRole("combobox", { name: "Resource type" }),
		).toBeDisabled();
		await expect(
			canvas.getByRole("status", { name: "Selected type" }),
		).toHaveTextContent("");
	},
};

/** A role's scope never changes, so the edit form shows it read-only. */
export const Disabled: Story = {
	args: { disabled: true, initial: "organization" },
	play: async ({ canvasElement }) => {
		const combobox = within(canvasElement).getByRole("combobox", {
			name: "Resource type",
		});
		await waitFor(() => expect(combobox).toHaveValue("Organization"));
		await expect(combobox).toBeDisabled();
	},
};

export const AFailedReloadKeepsTheTypes: Story = {
	play: async ({ canvasElement }) => {
		const combobox = await trigger(canvasElement);
		await failReads("/resource-types/search")();
		await expect(combobox).toBeEnabled();
		await expect(
			within(canvasElement).queryByRole("button", { name: "Try again" }),
		).toBeNull();
	},
};
