import { Box, Inline, Stack, Text } from "@nanostackorg/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { AnchorIcon, AnchorLogo } from "./AnchorLogo";

const meta = {
	title: "Brand/Anchor logo",
	component: AnchorLogo,
	parameters: { layout: "centered" },
} satisfies Meta<typeof AnchorLogo>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Sizes: Story = {
	render: () => (
		<Stack gap={6}>
			<Inline gap={6}>
				<Box className="text-accent-text">
					<AnchorLogo size="hero" label="Anchor" />
				</Box>
				<Box className="text-accent-text">
					<AnchorLogo size="xl" />
				</Box>
				<Box className="text-fg">
					<AnchorLogo size="lg" />
				</Box>
				<Box className="text-fg">
					<AnchorLogo size="md" />
				</Box>
				<Box className="text-fg">
					<AnchorLogo size="sm" />
				</Box>
			</Inline>
			<Inline gap={4}>
				<AnchorIcon size="lg" />
				<AnchorIcon size="md" />
				<AnchorIcon size="sm" />
				<Text as="span">Anchor</Text>
			</Inline>
		</Stack>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole("img", { name: "Anchor" })).toBeVisible();
		await expect(
			canvasElement.querySelectorAll('svg[aria-hidden="true"]'),
		).toHaveLength(7);
	},
};
