import { type LicenseFieldRules, LicenseFieldType } from "@/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { LicenseFieldRulesEditor } from "./LicenseFieldRulesEditor";

const meta = {
	title: "License/LicenseFieldRulesEditor",
	component: LicenseFieldRulesEditor,
	args: {
		idPrefix: "tier",
		type: LicenseFieldType.ENUM,
		rules: {},
		onChange: fn(),
	},
	render: (args) => {
		const [rules, setRules] = useState<LicenseFieldRules>(args.rules);
		return (
			<LicenseFieldRulesEditor
				{...args}
				rules={rules}
				onChange={(next) => {
					setRules(next);
					args.onChange(next);
				}}
			/>
		);
	},
} satisfies Meta<typeof LicenseFieldRulesEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllowedValuesCanBeTyped: Story = {
	play: async ({ args, canvasElement }) => {
		const values = within(canvasElement).getByRole("textbox");
		await userEvent.type(values, "free, pro plus,");
		await expect(values).toHaveValue("free, pro plus,");
		await expect(args.onChange).toHaveBeenLastCalledWith({
			values: ["free", "pro plus"],
		});
	},
};
