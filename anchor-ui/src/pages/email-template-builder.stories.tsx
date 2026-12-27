import { EmailTemplateVersionStatus } from "@/client";
import { ProductProvider } from "@/context/product/ProductContext";
import { installFakeFetch } from "@/lib/storybook/install-fake-fetch";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import EmailTemplateBuilderPage from "./email-template-builder";

const NAMES: Record<string, string> = {
	emt_welcome: "Welcome",
	emt_goodbye: "Goodbye",
};
const saveRequest = fn();

function TwoTemplates() {
	const [templateId, setTemplateId] = useState("emt_welcome");
	return (
		<>
			{Object.entries(NAMES).map(([id, name]) => (
				<button key={id} type="button" onClick={() => setTemplateId(id)}>
					Go to {name}
				</button>
			))}
			<EmailTemplateBuilderPage templateId={templateId} />
		</>
	);
}

const meta = {
	title: "Email/EmailTemplateBuilderPage",
	component: TwoTemplates,
	parameters: { layout: "fullscreen" },
	decorators: [
		(Story) => (
			<StoryQuery>
				<StoryRouter>
					<ProductProvider>
						<Story />
					</ProductProvider>
				</StoryRouter>
			</StoryQuery>
		),
	],
	beforeEach: () => {
		saveRequest.mockClear();
		return installFakeFetch(async (request) => {
			const { pathname } = new URL(request.url);
			if (pathname.endsWith("/products/search"))
				return Response.json({
					items: [{ id: "prd_story", name: "Acme" }],
					total: 1,
				});
			if (pathname.endsWith("/integrations"))
				return Response.json({ items: [] });
			if (pathname.endsWith("/examples"))
				return Response.json({ examples: [] });
			if (pathname.endsWith("/preview"))
				return Response.json({ subject: "", body_html: "", warnings: [] });
			const id = pathname.split("/templates/")[1].split("/")[0];
			const name = NAMES[id];
			if (!pathname.endsWith("/draft"))
				return Response.json({ id, name, slug: id });
			const draft = {
				id: `${id}_draft`,
				template_id: id,
				status: EmailTemplateVersionStatus.DRAFT,
				subject: `${name} subject`,
				body_html: `<p>${name}</p>`,
				variables: [],
			};
			if (request.method !== "PUT") return Response.json(draft);
			const changes = await request.json();
			saveRequest(id, changes);
			return Response.json({ ...draft, ...changes });
		});
	},
} satisfies Meta<typeof TwoTemplates>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The browser's Back button leads from one template straight to another. */
export const AnEditStaysWithItsTemplate: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(
			await canvas.findByRole("textbox", { name: "Subject" }),
			"!",
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Go to Goodbye" }),
		);
		await waitFor(() =>
			expect(
				canvas.getByRole("textbox", { name: "Template name" }),
			).toHaveValue("Goodbye"),
		);
		const subject = canvas.getByRole("textbox", { name: "Subject" });
		await expect(subject).toHaveValue("Goodbye subject");
		await userEvent.type(subject, "?");
		await waitFor(
			() =>
				expect(saveRequest).toHaveBeenCalledWith("emt_goodbye", {
					subject: "Goodbye subject?",
					body_html: "<p>Goodbye</p>",
					variables: [],
				}),
			{ timeout: 3000 },
		);
		await expect(saveRequest).toHaveBeenCalledWith("emt_welcome", {
			subject: "Welcome subject!",
			body_html: "<p>Welcome</p>",
			variables: [],
		});
	},
};
