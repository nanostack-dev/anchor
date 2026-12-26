import {
	type IntegrationInstanceResponse,
	IntegrationInstanceStatus,
	IntegrationProviderType,
} from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import {
	mockIntegrationBackend,
	returnToTheTab,
} from "@/lib/storybook/integration-backend";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import { ROUTE_PATHS } from "@/routes/routePaths";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import ClerkIntegrationPage from "./ClerkIntegration";

const timestamps = {
	created_at: "2026-10-03T12:00:00Z",
	updated_at: "2026-10-03T12:00:00Z",
};
const product = { ...timestamps, id: "prd_story", name: "Acme" };
const instance: IntegrationInstanceResponse = {
	...timestamps,
	id: "iint_story",
	product_id: product.id,
	provider_type: IntegrationProviderType.CLERK,
	config_version: 1,
	is_enabled: true,
	status: IntegrationInstanceStatus.ACTIVE,
};
const updateRequest = fn();
let backend: ReturnType<typeof mockIntegrationBackend>;

const meta = {
	title: "Integration/ClerkIntegration",
	component: ClerkIntegrationPage,
	parameters: { layout: "fullscreen" },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter
					routePath={ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK}
					initialPath={ROUTE_PATHS.PRODUCT_INTEGRATION_CLERK.replace(
						"$productId",
						product.id,
					)}
				>
					<ProductProvider>
						<Story />
					</ProductProvider>
				</StoryRouter>
			</StoryQuery>
		),
	],
	beforeEach: () => {
		updateRequest.mockClear();
		backend = mockIntegrationBackend({
			product,
			instance,
			onSave: updateRequest,
		});
		return backend.restore;
	},
} satisfies Meta<typeof ClerkIntegrationPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WebhookSecretIsTrimmed: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const secret = await canvas.findByLabelText("Webhook secret");
		await userEvent.type(secret, "  whsec_c3Rvcnk=  ");
		await userEvent.click(
			canvas.getByRole("button", { name: "Update configuration" }),
		);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenLastCalledWith({
				is_enabled: true,
				webhook_secret: "whsec_c3Rvcnk=",
			}),
		);
	},
};

export const BlankWebhookSecretKeepsTheStoredOne: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(await canvas.findByLabelText("Webhook secret"), "   ");
		await userEvent.click(canvas.getByRole("switch"));
		await userEvent.click(
			canvas.getByRole("button", { name: "Update configuration" }),
		);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenLastCalledWith({ is_enabled: false }),
		);
	},
};

const reloaded = { last_error: "Clerk refused the last call." };

async function reloadArrived(canvas: ReturnType<typeof within>) {
	await expect(await canvas.findByText(reloaded.last_error)).toBeVisible();
}

/** The integration is read again after a save. A slow answer keeps what was edited since. */
export const EditsSurviveTheReloadAfterASave: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const secret = await canvas.findByLabelText("Webhook secret");
		await userEvent.type(secret, "whsec_c3Rvcnk=");
		const releaseList = backend.holdList();
		const save = canvas.getByRole("button", { name: "Update configuration" });
		await userEvent.click(save);
		await waitFor(() => expect(updateRequest).toHaveBeenCalledOnce());
		await waitFor(() => expect(save).not.toHaveAttribute("aria-busy", "true"));
		await userEvent.click(canvas.getByRole("switch"));
		await userEvent.type(
			canvas.getByLabelText("Clerk API key (optional)"),
			"sk_test_story",
		);
		backend.change(reloaded);
		releaseList();
		await reloadArrived(canvas);
		await expect(canvas.getByRole("switch")).not.toBeChecked();
		await expect(secret).toHaveValue("");
		await expect(canvas.getByLabelText("Clerk API key (optional)")).toHaveValue(
			"sk_test_story",
		);
		const reset = canvas.getByRole("button", { name: "Reset" });
		await expect(reset).toBeEnabled();
		await userEvent.click(reset);
		await expect(canvas.getByRole("switch")).toBeChecked();
		await expect(reset).toBeDisabled();
	},
};

/** Coming back to the tab reads the integration again. */
export const EditsSurviveABackgroundReload: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const secret = await canvas.findByLabelText("Webhook secret");
		await userEvent.type(secret, "whsec_c3Rvcnk=");
		backend.change({ ...reloaded, is_enabled: false });
		returnToTheTab();
		await reloadArrived(canvas);
		await expect(secret).toHaveValue("whsec_c3Rvcnk=");
		await expect(canvas.getByRole("switch")).not.toBeChecked();
	},
};

export const EditsMadeDuringASaveAreKept: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const releaseSave = backend.holdSave();
		await userEvent.click(await canvas.findByRole("switch"));
		await userEvent.click(
			canvas.getByRole("button", { name: "Update configuration" }),
		);
		await waitFor(() => expect(updateRequest).toHaveBeenCalledOnce());
		const secret = canvas.getByLabelText("Webhook secret");
		await userEvent.type(secret, "whsec_c3Rvcnk=");
		backend.change(reloaded);
		releaseSave();
		await reloadArrived(canvas);
		await expect(secret).toHaveValue("whsec_c3Rvcnk=");
		await expect(canvas.getByRole("switch")).not.toBeChecked();
	},
};

export const ARefusedSaveKeepsTheEdits: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const secret = await canvas.findByLabelText("Webhook secret");
		await userEvent.type(secret, "whsec_c3Rvcnk=");
		await userEvent.click(canvas.getByRole("switch"));
		backend.refuseNextSave();
		const save = canvas.getByRole("button", { name: "Update configuration" });
		await userEvent.click(save);
		await waitFor(() => expect(updateRequest).toHaveBeenCalledOnce());
		await waitFor(() => expect(save).toBeEnabled());
		await expect(secret).toHaveValue("whsec_c3Rvcnk=");
		await expect(canvas.getByRole("switch")).not.toBeChecked();
		await userEvent.click(save);
		await waitFor(() => expect(updateRequest).toHaveBeenCalledTimes(2));
		await expect(updateRequest).toHaveBeenLastCalledWith({
			is_enabled: false,
			webhook_secret: "whsec_c3Rvcnk=",
		});
		await waitFor(() => expect(secret).toHaveValue(""));
	},
};

/** Neither the next save nor Reset waits for the reload. */
export const ResetAfterTwoSavesReturnsToTheLastOne: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const toggle = await canvas.findByRole("switch");
		const secret = canvas.getByLabelText("Webhook secret");
		const save = canvas.getByRole("button", { name: "Update configuration" });
		const reset = canvas.getByRole("button", { name: "Reset" });
		const releaseList = backend.holdList();
		await userEvent.click(toggle);
		await userEvent.click(save);
		await waitFor(() => expect(reset).toBeDisabled());
		await userEvent.type(secret, "whsec_c3Rvcnk=");
		await userEvent.click(save);
		await waitFor(() => expect(secret).toHaveValue(""));
		await expect(updateRequest).toHaveBeenLastCalledWith({
			is_enabled: false,
			webhook_secret: "whsec_c3Rvcnk=",
		});
		await userEvent.click(toggle);
		await expect(toggle).toBeChecked();
		await userEvent.click(reset);
		await expect(toggle).not.toBeChecked();
		await expect(reset).toBeDisabled();
		releaseList();
	},
};
