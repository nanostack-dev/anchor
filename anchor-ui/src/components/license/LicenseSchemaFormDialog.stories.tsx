import {
	LicenseFieldType,
	type LicenseSchemaResponse,
	UsageShape,
	client,
} from "@/client";
import { Button } from "@nanostackorg/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";

import { StoryQuery } from "@/lib/storybook/story-query";

import { LicenseSchemaFormDialog } from "./LicenseSchemaFormDialog";

const TIMESTAMPS = {
	created_at: "2026-08-01T09:00:00Z",
	updated_at: "2026-08-01T09:00:00Z",
};

const EXISTING_SCHEMA: LicenseSchemaResponse = {
	id: "lsc_2Nq8xKf3pLmR",
	product_id: "prd_2Nq8xKf3pLmR",
	description: "What an Echopoint organization license may carry.",
	fields: [
		{
			id: "lfd_2Nq8xKf3pLmA",
			name: "max_flows",
			type: LicenseFieldType.LIMIT,
			usage_shape: UsageShape.GAUGE,
			description: "Concurrent flows an organization may run",
			rules: { min: 0, max: 500 },
			...TIMESTAMPS,
		},
		{
			id: "lfd_2Nq8xKf3pLmB",
			name: "tier",
			type: LicenseFieldType.ENUM,
			rules: { values: ["free", "pro", "enterprise"] },
			...TIMESTAMPS,
		},
	],
	...TIMESTAMPS,
};

const meta = {
	title: "License/LicenseSchemaFormDialog",
	component: LicenseSchemaFormDialog,
	tags: ["autodocs"],
	args: {
		productId: "prd_2Nq8xKf3pLmR",
		trigger: (
			<Button variant="ghost" size="sm" type="button">
				Open
			</Button>
		),
	},
	decorators: [
		(Story) => (
			<StoryQuery>
				<Story />
			</StoryQuery>
		),
	],
} satisfies Meta<typeof LicenseSchemaFormDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A fresh create dialog starts with exactly one blank field, already open for
 * typing — an operator declaring a schema for the first time is never shown a
 * schema with zero fields, which the API would technically accept but nobody
 * wants.
 *
 * How fields are authored is covered by `License/LicenseSchemaEditor`; these
 * stories cover what the dialog itself owns.
 */
export const StartsWithOneBlankField: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Open" }));

		await screen.findByRole("heading", { name: "Create license schema" });
		await expect(screen.getByText("1 field")).toBeInTheDocument();
		await expect(screen.getByPlaceholderText("max_flows")).toBeInTheDocument();
	},
};

/**
 * Edit mode seeds the draft from the schema on the server, collapsed — the
 * reason to open an existing schema is to read it before changing one field.
 */
export const EditModeSeedsTheExistingSchema: Story = {
	args: { mode: "edit", existingSchema: EXISTING_SCHEMA },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Open" }));

		await screen.findByRole("heading", { name: "Edit license schema" });
		await expect(screen.getByText("2 fields")).toBeInTheDocument();
		await expect(
			screen.getByRole("button", { name: /^max_flows/ }),
		).toHaveAttribute("aria-expanded", "false");
		await expect(
			screen.getByDisplayValue(
				"What an Echopoint organization license may carry.",
			),
		).toBeInTheDocument();
	},
};

/**
 * Submitting an incomplete draft surfaces the error against the offending row
 * and leaves the dialog open. Nothing here touches the network: client-side
 * validation blocks the mutation before a request is ever built.
 */
export const InvalidSubmitNeverReachesTheApi: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Open" }));
		await screen.findByRole("heading", { name: "Create license schema" });

		await userEvent.click(
			screen.getByRole("button", { name: "Create schema" }),
		);

		await expect(screen.getByText("Name is required.")).toBeInTheDocument();
		await expect(
			screen.getByRole("heading", { name: "Create license schema" }),
		).toBeInTheDocument();
	},
};

/**
 * Text mode can hold source the parser cannot read. Submitting then would send
 * whatever last parsed rather than what the operator is looking at, and Visual
 * would drop the unreadable lines, so both wait until the source reads.
 */
export const UnreadableSourceBlocksSubmit: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("button", { name: "Open" }));
		await screen.findByRole("heading", { name: "Create license schema" });

		await userEvent.click(screen.getByRole("button", { name: "Text" }));
		await expect(screen.getByRole("button", { name: "Text" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		const editor = screen.getByRole("textbox", { name: "Fields" });
		const invalidSource = "max_flows: integer 0..100";
		await expect(editor).toHaveValue("");
		if ("__vitest_browser__" in globalThis) {
			const { userEvent: browserUserEvent } = await import("vitest/browser");
			await browserUserEvent.fill(editor, invalidSource);
		} else {
			await userEvent.type(editor, invalidSource);
		}
		await expect(screen.getByRole("textbox", { name: "Fields" })).toBe(editor);
		await expect(editor).toHaveValue(invalidSource);

		await expect(
			await screen.findByText(/`integer` is not a field type/),
		).toBeInTheDocument();
		await expect(
			screen.getByRole("button", { name: "Create schema" }),
		).toBeDisabled();
		await expect(screen.getByRole("button", { name: "Visual" })).toBeDisabled();

		await userEvent.clear(editor);
		await userEvent.click(editor);
		await userEvent.paste("seats: number 0..100");
		await userEvent.click(screen.getByRole("button", { name: "Visual" }));
		await expect(
			await screen.findByRole("button", { name: /^seats/ }),
		).toBeVisible();
		await expect(
			screen.getByRole("button", { name: "Create schema" }),
		).toBeEnabled();
	},
};

/**
 * Each editor mode renders its own copy of the mode switch, so the pressed
 * button unmounts. Focus moves to its replacement; otherwise the dialog takes
 * focus back a frame later, away from whatever the operator focused next.
 */
export const ModeSwitchKeepsFocus: Story = {
	play: async ({ canvasElement }) => {
		const nextFrame = () =>
			new Promise((resolve) => requestAnimationFrame(resolve));
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Open" }),
		);
		await screen.findByRole("heading", { name: "Create license schema" });

		await userEvent.click(screen.getByRole("button", { name: "Text" }));
		await nextFrame();
		await expect(screen.getByRole("button", { name: "Text" })).toHaveFocus();

		await userEvent.keyboard("{ArrowLeft}");
		await expect(screen.getByRole("button", { name: "Visual" })).toHaveFocus();
		await userEvent.keyboard("{Enter}");
		await nextFrame();
		await expect(screen.getByPlaceholderText("max_flows")).toBeInTheDocument();
		await expect(screen.getByRole("button", { name: "Visual" })).toHaveFocus();
	},
};

export const RenamePreservesUsageShapesInRequest: Story = {
	args: {
		mode: "edit",
		existingSchema: {
			...EXISTING_SCHEMA,
			fields: [
				...EXISTING_SCHEMA.fields,
				{
					...TIMESTAMPS,
					id: "lfd_runs",
					name: "monthly_runs",
					type: LicenseFieldType.LIMIT,
					usage_shape: UsageShape.WINDOWED_COUNTER,
					rules: { min: 0, max: 50000000 },
				},
			],
		},
	},
	play: async ({ canvasElement }) => {
		const previousConfig = client.getConfig();
		const requestBody = fn();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request))
					throw new Error("Expected a Request");
				expect(request.method).toBe("PUT");
				expect(new URL(request.url).pathname).toBe(
					`/v1/products/${EXISTING_SCHEMA.product_id}/licensing/schema`,
				);
				requestBody(await request.json());
				return Response.json(EXISTING_SCHEMA);
			},
		});
		try {
			await userEvent.click(
				within(canvasElement).getByRole("button", { name: "Open" }),
			);
			await userEvent.click(
				await screen.findByRole("button", { name: /^max_flows/ }),
			);
			const name = screen.getByDisplayValue("max_flows");
			await userEvent.clear(name);
			await userEvent.type(name, "max_flows2");
			await expect(
				screen.getByRole("combobox", { name: "Usage shape" }),
			).toHaveTextContent("Gauge");
			await userEvent.click(
				screen.getByRole("button", { name: /^monthly_runs/ }),
			);
			await expect(
				screen.getByRole("combobox", { name: "Usage shape" }),
			).toHaveTextContent("Windowed counter");
			await userEvent.click(screen.getByRole("button", { name: "Text" }));
			const source = screen.getByLabelText<HTMLTextAreaElement>("Fields");
			const editedSource = `${source.value}\n# Keep both usage shapes`;
			await userEvent.clear(source);
			await userEvent.click(source);
			await userEvent.paste(editedSource);
			await userEvent.click(screen.getByRole("button", { name: "Visual" }));
			await userEvent.click(
				screen.getByRole("button", { name: "Save schema" }),
			);
			await waitFor(() =>
				expect(requestBody).toHaveBeenCalledWith(
					expect.objectContaining({
						fields: [
							expect.objectContaining({
								name: "max_flows2",
								usage_shape: UsageShape.GAUGE,
							}),
							expect.objectContaining({
								name: "tier",
								type: LicenseFieldType.ENUM,
							}),
							expect.objectContaining({
								name: "monthly_runs",
								usage_shape: UsageShape.WINDOWED_COUNTER,
							}),
						],
					}),
				),
			);
			await expect(requestBody).toHaveBeenCalledTimes(1);
			await waitFor(() =>
				expect(
					screen.queryByRole("heading", { name: "Edit license schema" }),
				).not.toBeInTheDocument(),
			);
		} finally {
			client.setConfig(previousConfig);
		}
	},
};

export const MissingShapeRequiresAnExplicitChoice: Story = {
	args: {
		mode: "edit",
		existingSchema: {
			...EXISTING_SCHEMA,
			fields: [{ ...EXISTING_SCHEMA.fields[0], usage_shape: undefined }],
		},
	},
	play: async ({ canvasElement }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Open" }),
		);
		await userEvent.click(
			await screen.findByRole("button", { name: "Save schema" }),
		);
		await expect(
			screen.getByText("Choose a usage shape for this limit."),
		).toBeVisible();
		await userEvent.click(
			screen.getByRole("combobox", { name: "Usage shape" }),
		);
		await expect(await screen.findByRole("listbox")).toBeVisible();
		await userEvent.click(
			screen.getByRole("option", { name: "Windowed counter" }),
		);
		await userEvent.click(screen.getByRole("button", { name: "Text" }));
		await expect(
			screen.getByLabelText<HTMLTextAreaElement>("Fields").value,
		).toContain("limit windowed_counter");
	},
};
