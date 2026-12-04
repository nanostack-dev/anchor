import {
	type EmailSendRecordResponse,
	EmailSendStatus,
	type ProductResponse,
} from "@/client";
import { client } from "@/client/client.gen";
import { ProductProvider } from "@/context/product/ProductContext";
import { StoryQuery } from "@/lib/storybook/story-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, waitFor } from "storybook/test";

import { EmailSendsDatatable } from "./EmailSendsDatatable";

const PRODUCT_ID = "prd_2Nq8xKf3pLmR";
const STAMP = "2026-11-30T04:31:00Z";
const LONG_SUBJECT =
	"1 of 114 flows failed on Daily echopoint, all suites (self-hosted runner pool)";

const PRODUCT: ProductResponse = {
	id: PRODUCT_ID,
	tenant_id: "tenant_story",
	name: "Lumen Docs",
	config: { protected: false, organization_api_keys: { prefix: "lumen" } },
	created_at: STAMP,
	updated_at: STAMP,
};

function send(
	id: string,
	to: string,
	subject: string,
	status: EmailSendStatus,
): EmailSendRecordResponse {
	return {
		id,
		product_id: PRODUCT_ID,
		to_address: to,
		from_address: "noreply@lumen-docs.test",
		subject,
		status,
		sent_at: status === EmailSendStatus.SENT ? STAMP : null,
		created_at: STAMP,
		updated_at: STAMP,
	};
}

const SENDS = [
	send(
		"snd_1",
		"garbage+send-history@nanostack.dev",
		LONG_SUBJECT,
		EmailSendStatus.SENT,
	),
	send(
		"snd_2",
		"garbage+send-history-invite@nanostack.dev",
		"You are invited to join Lumen Docs on Anchor, the workspace your team uses",
		EmailSendStatus.SENT,
	),
	send(
		"snd_3",
		"garbage@nanostack.dev",
		"Short subject",
		EmailSendStatus.FAILED,
	),
];

function installSendsBackend() {
	const previousConfig = client.getConfig();
	client.setConfig({
		baseUrl: window.location.origin,
		fetch: async (input) => {
			if (!(input instanceof Request)) throw new Error("Expected a Request");
			const path = new URL(input.url).pathname;
			if (path === "/v1/products/search")
				return Response.json({ items: [PRODUCT], total: 1, count: 1 });
			if (path === `/v1/products/${PRODUCT_ID}/email/sends/search`)
				return Response.json({
					items: SENDS,
					total: SENDS.length,
					count: SENDS.length,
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

const meta = {
	title: "Email/EmailSendsDatatable",
	component: EmailSendsDatatable,
	parameters: { layout: "padded" },
	beforeEach: () => {
		localStorage.removeItem("selectedProductId");
		return installSendsBackend();
	},
	decorators: [
		(Story) => (
			<StoryQuery>
				<ProductProvider>
					<Story />
				</ProductProvider>
			</StoryQuery>
		),
	],
} satisfies Meta<typeof EmailSendsDatatable>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A long subject stays on one line inside its own column. */
export const LongSubjectsStayInTheirColumn: Story = {
	play: async () => {
		const subject = await screen.findByTitle(LONG_SUBJECT);
		const cell = subject.closest("td");
		const statusCell = cell?.nextElementSibling;
		if (!cell || !statusCell) throw new Error("Expected the subject cell");
		await waitFor(() => {
			expect(subject.getBoundingClientRect().right).toBeLessThanOrEqual(
				statusCell.getBoundingClientRect().left + 0.5,
			);
		});
		const line = Number.parseFloat(getComputedStyle(subject).lineHeight);
		expect(
			subject.parentElement?.getBoundingClientRect().height,
		).toBeLessThanOrEqual(line + 0.5);
	},
};
