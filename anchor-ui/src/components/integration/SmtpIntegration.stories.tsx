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
import SmtpIntegrationPage from "./SmtpIntegration";

const timestamps = {
	created_at: "2026-10-03T12:00:00Z",
	updated_at: "2026-10-03T12:00:00Z",
};
const product = { ...timestamps, id: "prd_story", name: "Acme" };
const instance: IntegrationInstanceResponse = {
	...timestamps,
	id: "iint_story",
	product_id: product.id,
	provider_type: IntegrationProviderType.SMTP,
	config_version: 1,
	is_enabled: true,
	status: IntegrationInstanceStatus.ACTIVE,
	public_config: {
		host: "smtp.example.com",
		port: 2525,
		username: "mailer",
		from_address: "hello@example.com",
	},
};
const updateRequest = fn();
let backend: ReturnType<typeof mockIntegrationBackend>;

const meta = {
	title: "Integration/SmtpIntegration",
	component: SmtpIntegrationPage,
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter
					routePath={ROUTE_PATHS.PRODUCT_INTEGRATION_SMTP}
					initialPath={ROUTE_PATHS.PRODUCT_INTEGRATION_SMTP.replace(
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
	parameters: { layout: "fullscreen", created: true },
	beforeEach: ({ parameters }) => {
		updateRequest.mockClear();
		backend = mockIntegrationBackend({
			product,
			instance,
			created: parameters.created,
			onSave: updateRequest,
		});
		return backend.restore;
	},
} satisfies Meta<typeof SmtpIntegrationPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PortOutOfRangeIsRefused: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const port = await canvas.findByDisplayValue("2525");
		const save = canvas.getByRole("button", { name: "Update configuration" });
		for (const wrong of ["abc", "0", "25x", "70000"]) {
			await userEvent.clear(port);
			await userEvent.type(port, wrong);
			await userEvent.click(save);
			await expect(
				await canvas.findByText("Port must be 1–65535"),
			).toBeVisible();
		}
		await expect(updateRequest).not.toHaveBeenCalled();

		await userEvent.clear(port);
		await userEvent.click(save);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenCalledWith(
				expect.objectContaining({
					config: expect.objectContaining({ port: 587 }),
				}),
			),
		);
	},
};

const reloaded = { last_error: "The relay refused the last login." };

async function reloadArrived(canvas: ReturnType<typeof within>) {
	await expect(await canvas.findByText(reloaded.last_error)).toBeVisible();
}

/** A reload brings what was saved elsewhere, except where this person is editing. */
export const EditsSurviveABackgroundReload: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const username = await canvas.findByDisplayValue("mailer");
		await userEvent.clear(username);
		await userEvent.type(username, "my-mailer");
		backend.change({
			...reloaded,
			public_config: {
				...instance.public_config,
				host: "smtp.moved.example.com",
				username: "their-mailer",
			},
		});
		returnToTheTab();
		await reloadArrived(canvas);
		await expect(username).toHaveValue("my-mailer");
		await expect(canvas.getByLabelText("Host")).toHaveValue(
			"smtp.moved.example.com",
		);
	},
};

/** An edit made while a save runs is still an edit: the next save sends it. */
export const EditsMadeDuringASaveAreSentNext: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const releaseSave = backend.holdSave();
		const host = await canvas.findByDisplayValue("smtp.example.com");
		await userEvent.clear(host);
		await userEvent.type(host, "smtp.new.example.com");
		const save = canvas.getByRole("button", { name: "Update configuration" });
		await userEvent.click(save);
		await waitFor(() => expect(updateRequest).toHaveBeenCalledOnce());
		const username = canvas.getByLabelText("Username");
		await userEvent.clear(username);
		await userEvent.type(username, "my-mailer");
		releaseSave();
		await expect(await canvas.findByText("Settings saved")).toBeVisible();
		await expect(username).toHaveValue("my-mailer");
		await userEvent.click(save);
		await waitFor(() =>
			expect(updateRequest).toHaveBeenLastCalledWith(
				expect.objectContaining({
					config: expect.objectContaining({
						host: "smtp.new.example.com",
						username: "my-mailer",
					}),
				}),
			),
		);
	},
};

export const EditsMadeDuringTheCreationAreKept: Story = {
	parameters: { created: false },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(
			await canvas.findByLabelText("Host"),
			"smtp.example.com",
		);
		await userEvent.type(canvas.getByLabelText("Username"), "mailer");
		await userEvent.type(canvas.getByLabelText("Password"), "story-password");
		await userEvent.type(
			canvas.getByLabelText("From address"),
			"hello@example.com",
		);
		const releaseSave = backend.holdSave();
		await userEvent.click(
			canvas.getByRole("button", { name: "Create SMTP integration" }),
		);
		await waitFor(() => expect(updateRequest).toHaveBeenCalledOnce());
		const username = canvas.getByLabelText("Username");
		await userEvent.clear(username);
		await userEvent.type(username, "billing-mailer");
		releaseSave();
		await expect(
			await canvas.findByRole("button", { name: "Delete integration" }),
		).toBeVisible();
		await expect(canvas.getByLabelText("Username")).toHaveValue(
			"billing-mailer",
		);
		await expect(canvas.getByLabelText("Password (optional)")).toHaveValue("");
	},
};
