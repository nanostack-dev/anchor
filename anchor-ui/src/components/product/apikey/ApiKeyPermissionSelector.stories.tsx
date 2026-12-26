import type { ProductPermissionResponse } from "@/client";
import { client } from "@/client/client.gen";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";

import { ApiKeyPermissionSelector } from "./ApiKeyPermissionSelector";

const PRODUCT_ID = "prd_2Nq8xKf3pLmR";

function permission(
	name: string,
	description: string,
): ProductPermissionResponse {
	return {
		product_id: PRODUCT_ID,
		name,
		description,
		created_at: "2026-09-01T09:00:00Z",
		updated_at: "2026-09-01T09:00:00Z",
	};
}

const PERMISSIONS = [
	permission("organization:read", "Read organizations"),
	permission("organization:create", "Create organizations"),
	permission("product_user:read", "Read product users"),
];

function installPermissionBackend() {
	const previousConfig = client.getConfig();
	client.setConfig({
		baseUrl: window.location.origin,
		fetch: async (input) => {
			if (!(input instanceof Request)) throw new Error("Expected a Request");
			const path = new URL(input.url).pathname;
			if (path.endsWith("/permissions/search"))
				return Response.json({
					items: PERMISSIONS,
					total: PERMISSIONS.length,
					count: PERMISSIONS.length,
				});
			return Response.json(
				{ errors: [{ code: "NOT_FOUND", message: `No fake for ${path}` }] },
				{ status: 404 },
			);
		},
	});
	return () => {
		client.setConfig({
			...previousConfig,
			fetch: previousConfig.fetch ?? globalThis.fetch.bind(globalThis),
		});
	};
}

function Controlled() {
	const [value, setValue] = useState<string[]>([]);
	return (
		<div className="max-w-[40rem]">
			<ApiKeyPermissionSelector
				productId={PRODUCT_ID}
				value={value}
				onChange={setValue}
			/>
		</div>
	);
}

const meta = {
	title: "Product/ApiKeyPermissionSelector",
	component: Controlled,
	parameters: { layout: "padded" },
	beforeEach: installPermissionBackend,
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<Story />
				</StoryRouter>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof Controlled>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Permissions that did not load are not the same as none configured. */
export const FailedToLoad: Story = {
	beforeEach: () => {
		let failed = false;
		return installFakeFetch(async () => {
			if (failed) return Response.json({ items: PERMISSIONS });
			failed = true;
			return new Response(null, { status: 503 });
		});
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The permissions did not load"),
		).toBeVisible();
		await expect(canvas.queryByText("No permissions configured")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(
			await canvas.findByRole("checkbox", { name: /organization:read/ }),
		).toBeVisible();
	},
};

/** The view switch beside the search keeps its full labels. */
export const ViewSwitchIsNotClipped: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const selected = await canvas.findByRole("button", { name: "Selected" });
		const all = canvas.getByRole("button", { name: "All" });
		for (const item of [all, selected])
			for (const part of [item, ...Array.from(item.querySelectorAll("*"))])
				await expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth);

		await userEvent.click(
			canvas.getByRole("checkbox", { name: /organization:read/ }),
		);
		await userEvent.click(selected);
		await expect(selected).toHaveAttribute("aria-pressed", "true");
		await expect(canvas.getByText("1 selected")).toBeVisible();
		await expect(
			canvas.queryByRole("checkbox", { name: /organization:create/ }),
		).not.toBeInTheDocument();
	},
};
