import { client } from "@/client";
import { navigationController } from "@/lib/NavigationController";
import { StoryQuery } from "@/lib/storybook/story-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { AnyRouter } from "@tanstack/react-router";
import { expect, fn, waitFor, within } from "storybook/test";
import { AuthProvider, useAuth } from "./AuthContext";

const AUTH_STATE_KEY = "anchor_auth_state";
const navigate = fn();

function sessionOf(userId: string, expiresInSeconds: number): string {
	const claims = {
		user_id: userId,
		tenant_id: "tnt_story",
		exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
	};
	return JSON.stringify({
		user: claims,
		token: `e30.${btoa(JSON.stringify(claims))}.`,
		timestamp: Date.now(),
	});
}

/** Another document of this origin, so the browser itself reports its writes here. */
function inAnotherTab(write: (storage: Storage) => void) {
	const tab = document.createElement("iframe");
	document.body.append(tab);
	if (tab.contentWindow) write(tab.contentWindow.localStorage);
	tab.remove();
}

function Session() {
	const { user, authFlowState, authError } = useAuth();
	return (
		<>
			<p>User: {user?.user_id ?? "none"}</p>
			<p>State: {authFlowState}</p>
			<p>Error: {authError?.type ?? "none"}</p>
		</>
	);
}

const meta = {
	title: "Auth/AuthProvider",
	component: Session,
	decorators: [
		(Story) => (
			<StoryQuery>
				<AuthProvider>
					<Story />
				</AuthProvider>
			</StoryQuery>
		),
	],
	beforeEach: ({ parameters }) => {
		navigate.mockClear();
		navigationController.setRouter({
			state: { location: { pathname: "/products", search: {} } },
			navigate,
		} as unknown as AnyRouter);
		localStorage.setItem(
			AUTH_STATE_KEY,
			sessionOf("user_ada", parameters.sessionSeconds ?? 3600),
		);

		const previousFetch = window.fetch;
		window.fetch = async (input, init) =>
			String(input).endsWith("/health")
				? Response.json({ tenant_initialized: true })
				: previousFetch(input, init);
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async () =>
				new Response(null, { status: parameters.refreshStatus ?? 401 }),
		});
		return () => {
			window.fetch = previousFetch;
			client.setConfig(previous);
			localStorage.removeItem(AUTH_STATE_KEY);
		};
	},
} satisfies Meta<typeof Session>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FollowsAnotherTab: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("User: user_ada")).toBeVisible();
		await expect(await canvas.findByText("State: authenticated")).toBeVisible();

		inAnotherTab((storage) =>
			storage.setItem(AUTH_STATE_KEY, sessionOf("user_grace", 3600)),
		);
		await expect(await canvas.findByText("User: user_grace")).toBeVisible();
		await expect(navigate).not.toHaveBeenCalled();

		inAnotherTab((storage) => storage.removeItem(AUTH_STATE_KEY));
		await expect(await canvas.findByText("User: none")).toBeVisible();
		await expect(canvas.getByText("State: unauthenticated")).toBeVisible();
		await waitFor(() =>
			expect(navigate).toHaveBeenCalledWith({ to: "/login" }),
		);
	},
};

async function returnToTheTabAfterExpiry() {
	await waitFor(
		() => {
			const { user } = JSON.parse(localStorage.getItem(AUTH_STATE_KEY) ?? "{}");
			expect(user.exp * 1000).toBeLessThan(Date.now());
		},
		{ timeout: 5000 },
	);
	window.dispatchEvent(new Event("visibilitychange"));
}

export const EndedSessionSignsOut: Story = {
	parameters: { sessionSeconds: 2, refreshStatus: 401 },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("State: authenticated");
		await returnToTheTabAfterExpiry();
		await expect(
			await canvas.findByText("State: unauthenticated"),
		).toBeVisible();
		await expect(canvas.getByText("User: none")).toBeVisible();
		await expect(navigate).toHaveBeenCalledWith({
			to: "/login",
			search: { redirect: "/products" },
		});
		await expect(localStorage.getItem(AUTH_STATE_KEY)).toBeNull();
	},
};

export const RefreshOutageKeepsTheSession: Story = {
	parameters: { sessionSeconds: 2, refreshStatus: 503 },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByText("State: authenticated");
		await returnToTheTabAfterExpiry();
		await expect(await canvas.findByText("Error: token")).toBeVisible();
		await expect(canvas.getByText("User: user_ada")).toBeVisible();
		await expect(navigate).not.toHaveBeenCalled();
		await expect(localStorage.getItem(AUTH_STATE_KEY)).not.toBeNull();
	},
};
