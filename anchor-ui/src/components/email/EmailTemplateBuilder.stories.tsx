import {
	type EmailTemplateDraftUpdateRequest,
	type EmailTemplateResponse,
	type EmailTemplateUpdateRequest,
	type EmailTemplateVersionResponse,
	EmailTemplateVersionStatus,
	EmailVariableType,
	type TemplateExample,
	client,
} from "@/client";
import { holdReads } from "@/lib/storybook/hold-reads";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	QueryClient,
	QueryClientProvider,
	onlineManager,
} from "@tanstack/react-query";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";
import { EmailTemplateBuilder } from "./EmailTemplateBuilder";

const timestamps = {
	created_at: "2026-10-03T12:00:00Z",
	updated_at: "2026-10-03T12:00:00Z",
};
const template: EmailTemplateResponse = {
	...timestamps,
	id: "emt_story",
	product_id: "prd_story",
	slug: "welcome",
	name: "Welcome email",
	is_active: true,
	draft_version_id: "emv_story",
};
const draft: EmailTemplateVersionResponse = {
	...timestamps,
	id: "emv_story",
	template_id: template.id,
	version_number: 1,
	status: EmailTemplateVersionStatus.DRAFT,
	subject: "Welcome {{ .name }}",
	body_html: "<h1>Hello {{ .name }}</h1>",
	variables: [
		{ name: "name", type: EmailVariableType.STRING, required: false },
	],
};
/** The API leaves out what is false or empty in a variable. */
const asStored = (
	changes: EmailTemplateDraftUpdateRequest,
): EmailTemplateDraftUpdateRequest =>
	JSON.parse(
		JSON.stringify(changes, (_, field) =>
			field === false || field?.length === 0 ? undefined : field,
		),
	);
const saveRequest = fn();
const publishRequest = fn();
const renameRequest = fn();
let renameAnswer = Promise.resolve();
let saveAnswer = Promise.resolve();
const saveExamplesRequest = fn();
const examplesRequest = fn();
const widthChanges = new EventTarget();
let isWide = false;
const releaseExamples = fn<() => void>();
interface ElsewhereChanges {
	draft?: Partial<EmailTemplateVersionResponse>;
	template?: Partial<EmailTemplateResponse>;
	examples?: TemplateExample[];
	deleted?: boolean;
	failNextRead?: { draft?: number; template?: number };
}
let changeElsewhere: (changes: ElsewhereChanges) => void = () => {};
const savedExample = {
	id: "ex_saved",
	name: "Welcome for Aleksandra Wiśniewska-Kowalczyk",
	variables: { name: "Aleksandra Wiśniewska-Kowalczyk" },
} satisfies TemplateExample;
const worstCaseExamples = [
	savedExample,
	{ id: "ex_short", name: "Jo", variables: { name: "Jo" } },
	{
		id: "ex_cjk",
		name: "王秀英 — 国際請求書のプレビュー",
		variables: { name: "王秀英" },
	},
] satisfies TemplateExample[];

function BuilderHarness({
	leavable = false,
	path,
}: { leavable?: boolean; path?: string }) {
	const [queryClient] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					queries: { retry: false },
					// As in the app: only the template's own saves wait for the network.
					mutations: { networkMode: "always" },
				},
			}),
	);
	const [open, setOpen] = useState(true);
	return (
		<StoryRouter initialPath={path}>
			<QueryClientProvider client={queryClient}>
				{leavable ? (
					<button type="button" onClick={() => setOpen(!open)}>
						{open ? "Leave the template" : "Open the template"}
					</button>
				) : null}
				{open ? (
					<EmailTemplateBuilder
						productId={template.product_id}
						templateId={template.id}
					/>
				) : null}
			</QueryClientProvider>
		</StoryRouter>
	);
}

const meta = {
	title: "Email/EmailTemplateBuilder",
	component: BuilderHarness,
	parameters: { layout: "fullscreen" },
	beforeEach: ({ parameters }) => {
		saveRequest.mockClear();
		publishRequest.mockClear();
		renameRequest.mockClear();
		renameAnswer = Promise.resolve();
		saveAnswer = Promise.resolve();
		saveExamplesRequest.mockClear();
		examplesRequest.mockClear();
		releaseExamples.mockReset();
		let examples: TemplateExample[] = parameters.initialExamples ?? [];
		let storedDraft = { ...draft, ...parameters.initialDraft };
		let storedTemplate = template;
		let isDeleted = false;
		changeElsewhere = (changes) => {
			storedDraft = { ...storedDraft, ...changes.draft };
			storedTemplate = { ...storedTemplate, ...changes.template };
			Object.assign(failFirstRead, changes.failNextRead);
			examples = changes.examples ?? examples;
			isDeleted = changes.deleted ?? false;
		};
		let exampleFailures = parameters.failExamplesOnce ? 1 : 0;
		const failFirstRead: { draft?: number; template?: number } = {
			...parameters.failFirstRead,
		};
		const refusedRead = (record: "draft" | "template") => {
			const status = failFirstRead[record];
			delete failFirstRead[record];
			return status && new Response(null, { status });
		};
		const examplesReady = parameters.deferExamples
			? new Promise<void>((resolve) =>
					releaseExamples.mockImplementation(resolve),
				)
			: Promise.resolve();
		const previous = client.getConfig();
		client.setConfig({
			baseUrl: window.location.origin,
			fetch: async (request) => {
				if (!(request instanceof Request)) throw new Error("Expected Request");
				const url = new URL(request.url);
				if (url.pathname.endsWith("/integrations"))
					return parameters.failIntegrations
						? new Response(null, { status: 503 })
						: Response.json({ items: [] });
				if (isDeleted) return new Response(null, { status: 404 });
				if (url.pathname.endsWith("/draft")) {
					if (request.method === "PUT") {
						const changes: EmailTemplateDraftUpdateRequest =
							await request.json();
						saveRequest(changes);
						if (parameters.failDraftSave)
							return Response.json(
								{
									errors: [
										{ code: "INTERNAL_ERROR", message: "Drafts unavailable" },
									],
								},
								{ status: 503 },
							);
						await saveAnswer;
						storedDraft = { ...storedDraft, ...asStored(changes) };
						return Response.json(storedDraft);
					}
					return refusedRead("draft") || Response.json(storedDraft);
				}
				if (url.pathname.endsWith("/publish")) {
					publishRequest();
					if (parameters.losePublish) throw new TypeError("Failed to fetch");
					return Response.json(draft);
				}
				if (url.pathname.endsWith("/preview"))
					return Response.json({
						subject: "Welcome",
						body_html: "<h1>Hello</h1>",
						warnings: [],
					});
				if (url.pathname.endsWith("/examples")) {
					if (request.method === "PUT") {
						const payload: { examples: TemplateExample[] } =
							await request.json();
						saveExamplesRequest(payload);
						examples = payload.examples;
					} else {
						examplesRequest();
						if (exampleFailures > 0) {
							exampleFailures -= 1;
							return Response.json(
								{
									errors: [
										{
											code: "INTERNAL_ERROR",
											message: "Examples storage unavailable",
										},
									],
								},
								{ status: 503 },
							);
						}
						await examplesReady;
					}
					return Response.json({ examples });
				}
				if (url.pathname.endsWith(`/templates/${template.id}`)) {
					if (parameters.failRename && request.method !== "GET")
						return Response.json(
							{
								errors: [
									{ code: "INTERNAL_ERROR", message: "Templates unavailable" },
								],
							},
							{ status: 503 },
						);
					if (request.method !== "GET") {
						const changes: EmailTemplateUpdateRequest = await request.json();
						renameRequest(changes);
						await renameAnswer;
						storedTemplate = { ...storedTemplate, ...changes };
						return Response.json(storedTemplate);
					}
					return refusedRead("template") || Response.json(storedTemplate);
				}
				throw new Error(`Unexpected request ${request.method} ${url.pathname}`);
			},
		});
		return () => {
			releaseExamples();
			client.setConfig(previous);
		};
	},
} satisfies Meta<typeof BuilderHarness>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ExamplesLoading: Story = {
	parameters: { deferExamples: true, initialExamples: [savedExample] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		await waitFor(() => expect(examplesRequest).toHaveBeenCalledTimes(1));
	},
};

export const FailedExamplesRetryWithoutReplacingSavedData: Story = {
	parameters: { failExamplesOnce: true, initialExamples: [savedExample] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		const panel = within(canvas.getByRole("tabpanel", { name: "Examples" }));
		await expect(
			await panel.findByText("Could not load examples.", { exact: true }),
		).toBeVisible();
		await expect(
			panel.getByRole("button", { name: "New example" }),
		).toBeDisabled();
		await expect(
			panel.getByRole("button", { name: "Save examples" }),
		).toBeDisabled();
		await expect(
			panel.queryByText("No examples yet", { exact: true }),
		).not.toBeInTheDocument();
		await userEvent.click(panel.getByRole("button", { name: "Retry" }));
		await waitFor(() => expect(examplesRequest).toHaveBeenCalledTimes(2));
		await waitFor(() =>
			expect(panel.getByPlaceholderText("Example name")).toHaveValue(
				savedExample.name,
			),
		);
		await expect(panel.getByPlaceholderText("value for .name")).toHaveValue(
			"Aleksandra Wiśniewska-Kowalczyk",
		);
		await expect(
			panel.getByRole("button", { name: "New example" }),
		).toBeEnabled();
		await expect(
			panel.getByRole("button", { name: "Save examples" }),
		).toBeEnabled();
		await expect(
			panel.queryByText("Could not load examples.", { exact: true }),
		).not.toBeInTheDocument();
	},
};

export const Empty: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		const panel = within(canvas.getByRole("tabpanel", { name: "Examples" }));
		await waitFor(() =>
			expect(panel.getByRole("button", { name: "New example" })).toBeEnabled(),
		);
		await expect(
			panel.getByText("No examples yet", { exact: true }),
		).toBeVisible();
		await expect(
			panel.getByRole("button", { name: "Save examples" }),
		).toBeEnabled();
	},
};

export const One: Story = {
	parameters: { initialExamples: [savedExample] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		const panel = within(canvas.getByRole("tabpanel", { name: "Examples" }));
		await waitFor(() =>
			expect(panel.getByPlaceholderText("Example name")).toHaveValue(
				savedExample.name,
			),
		);
		await expect(
			panel.getByText("Examples (1)", { exact: true }),
		).toBeVisible();
		await expect(panel.getByPlaceholderText("value for .name")).toHaveValue(
			"Aleksandra Wiśniewska-Kowalczyk",
		);
	},
};

export const WorstCase: Story = {
	parameters: { initialExamples: worstCaseExamples },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		const panel = within(canvas.getByRole("tabpanel", { name: "Examples" }));
		await waitFor(() =>
			expect(panel.getByPlaceholderText("Example name")).toHaveValue(
				savedExample.name,
			),
		);
		await expect(
			panel.getByText("Examples (3)", { exact: true }),
		).toBeVisible();
		for (const example of worstCaseExamples) {
			await userEvent.click(panel.getByRole("button", { name: example.name }));
			await expect(panel.getByPlaceholderText("Example name")).toHaveValue(
				example.name,
			);
			await expect(panel.getByPlaceholderText("value for .name")).toHaveValue(
				example.variables.name,
			);
		}
		await userEvent.click(panel.getByRole("button", { name: "Save examples" }));
		await waitFor(() =>
			expect(saveExamplesRequest).toHaveBeenCalledWith({
				examples: worstCaseExamples,
			}),
		);
	},
};

export const DelayedExamplesPreserveSavedAndNew: Story = {
	parameters: { deferExamples: true, initialExamples: [savedExample] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		const panel = within(canvas.getByRole("tabpanel", { name: "Examples" }));
		await waitFor(() => expect(examplesRequest).toHaveBeenCalledTimes(1));
		await expect(
			panel.getByRole("button", { name: "New example" }),
		).toBeDisabled();
		await expect(
			panel.getByRole("button", { name: "Save examples" }),
		).toBeDisabled();
		await expect(
			panel.getByText("Loading examples…", { exact: true }),
		).toBeVisible();
		await expect(
			panel.queryByText("No examples yet", { exact: true }),
		).not.toBeInTheDocument();
		releaseExamples();
		await waitFor(() =>
			expect(panel.getByRole("button", { name: "New example" })).toBeEnabled(),
		);
		await expect(panel.getByPlaceholderText("Example name")).toHaveValue(
			savedExample.name,
		);
		await expect(panel.getByPlaceholderText("value for .name")).toHaveValue(
			"Aleksandra Wiśniewska-Kowalczyk",
		);
		await userEvent.click(panel.getByRole("button", { name: "New example" }));
		const name = panel.getByPlaceholderText("Example name");
		await userEvent.clear(name);
		await userEvent.click(name);
		await userEvent.paste("Invoice preview for 王秀英");
		const value = panel.getByPlaceholderText("value for .name");
		await userEvent.clear(value);
		await userEvent.click(value);
		await userEvent.paste("王秀英");
		await userEvent.click(panel.getByRole("button", { name: "Save examples" }));
		await waitFor(() =>
			expect(saveExamplesRequest).toHaveBeenCalledWith({
				examples: [
					savedExample,
					{
						id: expect.any(String),
						name: "Invoice preview for 王秀英",
						variables: { name: "王秀英" },
					},
				],
			}),
		);
		await expect(
			panel.getByRole("button", { name: savedExample.name }),
		).toBeVisible();
		await expect(panel.getByPlaceholderText("Example name")).toHaveValue(
			"Invoice preview for 王秀英",
		);
	},
};

export const BoundedEditorAndDraftSurviveTabSwitch: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const subject = await canvas.findByRole("textbox", { name: "Subject" });
		await expect(
			canvas.getByRole("textbox", { name: "Template name" }),
		).toHaveValue("Welcome email");
		const editor = canvas.getByRole("region", { name: "HTML editor" });
		await expect(
			canvas.getByRole("button", { name: "Copy HTML" }),
		).toBeEnabled();
		// The editor is a lazy import: until it loads, a 47px spinner stands here.
		await waitFor(
			() => {
				expect(editor.getBoundingClientRect().height).toBeGreaterThan(200);
				expect(editor.getBoundingClientRect().height).toBeLessThan(
					window.innerHeight,
				);
			},
			{ timeout: 5000 },
		);
		await userEvent.clear(subject);
		await userEvent.click(subject);
		await userEvent.paste("Updated {{ .name }}");
		await userEvent.click(canvas.getByRole("tab", { name: "Variables (1)" }));
		const variableType = canvas.getByRole("combobox", {
			name: "Type for variable name",
		});
		await expect(variableType).toHaveTextContent(EmailVariableType.STRING);
		await userEvent.click(variableType);
		await expect(
			await within(canvasElement.ownerDocument.body).findByRole("listbox"),
		).toBeVisible();
		await userEvent.click(
			await within(canvasElement.ownerDocument.body).findByRole("option", {
				name: EmailVariableType.NUMBER,
			}),
		);
		await expect(variableType).toHaveTextContent(EmailVariableType.NUMBER);
		await userEvent.click(canvas.getByRole("checkbox", { name: "Required" }));
		await userEvent.click(canvas.getByRole("tab", { name: "Content" }));
		await expect(canvas.getByRole("textbox", { name: "Subject" })).toHaveValue(
			"Updated {{ .name }}",
		);
		await waitFor(() =>
			expect(saveRequest).toHaveBeenCalledWith(
				expect.objectContaining({
					subject: "Updated {{ .name }}",
					body_html: draft.body_html,
					variables: [
						expect.objectContaining({
							name: "name",
							type: EmailVariableType.NUMBER,
							required: true,
						}),
					],
				}),
			),
		);
		await expect(
			canvas
				.getByRole("region", { name: "HTML editor" })
				.getBoundingClientRect().height,
		).toBeGreaterThan(200);
	},
};

/** Publish sends the edits still waiting for the delayed save before it publishes. */
export const PublishSavesPendingEditsFirst: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const subject = await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.clear(subject);
		await userEvent.type(subject, "Hello again");
		await userEvent.click(canvas.getByRole("button", { name: "Publish" }));
		await waitFor(() => expect(publishRequest).toHaveBeenCalledTimes(1));
		await expect(saveRequest).toHaveBeenLastCalledWith(
			expect.objectContaining({ subject: "Hello again" }),
		);
		await expect(saveRequest.mock.invocationCallOrder.at(-1)).toBeLessThan(
			publishRequest.mock.invocationCallOrder[0],
		);
	},
};

/** Beside the sidebar a tablet has no room for two columns, so the preview is a tab. */
export const ReadableOnATablet: Story = {
	parameters: { initialExamples: [savedExample] },
	globals: { viewport: { value: "tablet", isRotated: false } },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(window.innerWidth).toBeLessThan(1280);
		await userEvent.click(
			await canvas.findByRole("tab", { name: "Variables (1)" }),
		);
		const list = canvas.getByRole("list", { name: "Variables" });
		const remove = within(list).getByRole("button", {
			name: "Remove variable name",
		});
		await expect(
			within(list)
				.getByRole("textbox", { name: "Variable name 1" })
				.getBoundingClientRect().width,
		).toBeGreaterThan(120);
		await expect(remove.getBoundingClientRect().right).toBeLessThanOrEqual(
			list.getBoundingClientRect().right,
		);
		await userEvent.click(canvas.getByRole("tab", { name: "Preview" }));
		await expect(await canvas.findByTitle("Email preview")).toBeVisible();
	},
};

/** The delayed save can finish after a person left. Coming back shows what it saved. */
export const EditsSavedAfterLeavingAreShownOnReturn: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const subject = await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.clear(subject);
		await userEvent.type(subject, "Hello again");
		await userEvent.click(
			canvas.getByRole("button", { name: "Leave the template" }),
		);
		await waitFor(
			() =>
				expect(saveRequest).toHaveBeenLastCalledWith(
					expect.objectContaining({ subject: "Hello again" }),
				),
			{ timeout: 3000 },
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Open the template" }),
		);
		await waitFor(() =>
			expect(canvas.getByRole("textbox", { name: "Subject" })).toHaveValue(
				"Hello again",
			),
		);
	},
};

/** What another person changed meanwhile replaces the copy kept from the last visit. */
export const ChangesMadeElsewhereAreShownOnReturn: Story = {
	args: { leavable: true },
	parameters: { initialExamples: [savedExample] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await waitFor(() => expect(examplesRequest).toHaveBeenCalled());
		await userEvent.click(
			canvas.getByRole("button", { name: "Leave the template" }),
		);
		changeElsewhere({
			draft: { subject: "Changed by a colleague" },
			examples: [{ id: "ex_new", name: "Ada", variables: { name: "Ada" } }],
		});
		await userEvent.click(
			canvas.getByRole("button", { name: "Open the template" }),
		);
		await waitFor(() =>
			expect(canvas.getByRole("textbox", { name: "Subject" })).toHaveValue(
				"Changed by a colleague",
			),
		);
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		await waitFor(() =>
			expect(canvas.getByPlaceholderText("Example name")).toHaveValue("Ada"),
		);
		await expect(canvas.getByPlaceholderText("value for .name")).toHaveValue(
			"Ada",
		);
	},
};

export const DeletedElsewhereIsNotShownOnReturn: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(
			canvas.getByRole("button", { name: "Leave the template" }),
		);
		changeElsewhere({ deleted: true });
		await userEvent.click(
			canvas.getByRole("button", { name: "Open the template" }),
		);
		await expect(await canvas.findByText("Template not found")).toBeVisible();
		await expect(canvas.queryByRole("textbox", { name: "Subject" })).toBeNull();
	},
};

export const FailedSaveBlocksPublish: Story = {
	parameters: { failDraftSave: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(
			await canvas.findByRole("textbox", { name: "Subject" }),
			"!",
		);
		await expect(
			await canvas.findByText("Save failed", {}, { timeout: 3000 }),
		).toBeVisible();
		await userEvent.click(canvas.getByRole("button", { name: "Publish" }));
		await expect(await canvas.findByRole("alert")).toHaveTextContent(
			"The template was not publishedDrafts unavailable",
		);
		await expect(publishRequest).not.toHaveBeenCalled();
	},
};

export const FailedRenameIsReported: Story = {
	parameters: { failRename: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(
			await canvas.findByRole("textbox", { name: "Template name" }),
			" v2",
		);
		await expect(
			await screen.findByText(
				"The template was not renamed",
				{},
				{ timeout: 5000 },
			),
		).toBeVisible();
		await expect(screen.getByText("Templates unavailable")).toBeVisible();
	},
};

export const ExampleEditsSurviveATabSwitch: Story = {
	parameters: { initialExamples: [savedExample] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		const value = await canvas.findByPlaceholderText("value for .name");
		await userEvent.clear(value);
		await userEvent.type(value, "Not saved yet");
		await userEvent.click(canvas.getByRole("tab", { name: "Content" }));
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		await expect(
			await canvas.findByPlaceholderText("value for .name"),
		).toHaveValue("Not saved yet");
	},
};

/** A nested template call has no end of its own, so the list around it still closes. */
export const ListAroundATemplateCallIsDetected: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const subject = await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.clear(subject);
		await userEvent.click(subject);
		await userEvent.paste('{{ range .items }}{{ template "row" . }}{{ end }}');
		await userEvent.click(canvas.getByRole("tab", { name: /^Variables/ }));
		await expect(
			await canvas.findByRole("button", { name: /^items\s*LIST/ }),
		).toBeVisible();
	},
};

async function leaveAndReturn(canvas: ReturnType<typeof within>) {
	await userEvent.click(
		canvas.getByRole("button", { name: "Leave the template" }),
	);
	await userEvent.click(
		canvas.getByRole("button", { name: "Open the template" }),
	);
}

/** Opened again before the reload, the builder holds the saved name and examples. */
export const ASaveShowsBeforeTheReload: Story = {
	args: { leavable: true },
	parameters: { initialExamples: [savedExample] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const name = await canvas.findByRole("textbox", { name: "Template name" });
		await userEvent.clear(name);
		await userEvent.type(name, "Goodbye email");
		await waitFor(
			() =>
				expect(renameRequest).toHaveBeenLastCalledWith({
					name: "Goodbye email",
				}),
			{ timeout: 3000 },
		);
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		const value = await canvas.findByPlaceholderText("value for .name");
		await userEvent.clear(value);
		await userEvent.type(value, "Ada");
		holdReads(`/templates/${template.id}`);
		holdReads("/examples");
		await userEvent.click(
			canvas.getByRole("button", { name: "Save examples" }),
		);
		await expect(await canvas.findByText("Saved")).toBeVisible();
		await leaveAndReturn(canvas);
		await expect(
			await canvas.findByRole("textbox", { name: "Template name" }),
		).toHaveValue("Goodbye email");
		await userEvent.click(canvas.getByRole("tab", { name: "Examples" }));
		await expect(
			await canvas.findByPlaceholderText("value for .name"),
		).toHaveValue("Ada");
	},
};

async function typeBeforeTheReload(
	canvas: ReturnType<typeof within>,
	elsewhere: ElsewhereChanges,
) {
	await canvas.findByRole("textbox", { name: "Subject" });
	await userEvent.click(
		canvas.getByRole("button", { name: "Leave the template" }),
	);
	changeElsewhere(elsewhere);
	const answerTemplate = holdReads(`/templates/${template.id}`);
	const answerDraft = holdReads("/draft");
	await userEvent.click(
		canvas.getByRole("button", { name: "Open the template" }),
	);
	const subject = await canvas.findByRole("textbox", { name: "Subject" });
	await expect(subject).toHaveValue(draft.subject);
	await userEvent.type(subject, "!");
	await afterTheDelayedSave();
	await expect(saveRequest).not.toHaveBeenCalled();
	await expect(canvas.getByRole("button", { name: "Publish" })).toBeDisabled();
	await expect(canvas.getByText("Not saved yet")).toBeVisible();
	return () => {
		answerTemplate();
		answerDraft();
	};
}

const afterTheDelayedSave = () =>
	new Promise((resolve) => setTimeout(resolve, 1200));

/** Typed over the copy of the last visit, an edit is saved once the reload shows that nothing changed. */
export const AnEditBeforeTheReloadIsSavedAfterIt: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const answerReads = await typeBeforeTheReload(canvas, {});
		answerReads();
		await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(1));
		await expect(saveRequest).toHaveBeenCalledWith({
			subject: `${draft.subject}!`,
			body_html: draft.body_html,
			variables: draft.variables,
		});
		await expect(canvas.queryByText(CHANGED_ELSEWHERE)).toBeNull();
		await expect(canvas.getByRole("button", { name: "Publish" })).toBeEnabled();
	},
};

const CHANGED_ELSEWHERE = "This template changed elsewhere";
const colleaguesDraft = {
	subject: "Changed by a colleague",
	body_html: "<h1>Written by a colleague</h1>",
	updated_at: "2026-10-03T12:05:00Z",
};

/** An edit typed over an old copy never replaces a colleague's newer version by itself. */
export const AnEditBeforeTheReloadCanReplaceANewerVersion: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const answerReads = await typeBeforeTheReload(canvas, {
			draft: colleaguesDraft,
		});
		answerReads();
		await expect(await canvas.findByText(CHANGED_ELSEWHERE)).toBeVisible();
		const subject = canvas.getByRole("textbox", { name: "Subject" });
		await expect(subject).toHaveValue(`${draft.subject}!`);
		await userEvent.type(subject, "!");
		await afterTheDelayedSave();
		await expect(saveRequest).not.toHaveBeenCalled();
		await expect(
			canvas.getByRole("button", { name: "Publish" }),
		).toBeDisabled();
		await userEvent.click(
			canvas.getByRole("button", { name: "Keep my changes" }),
		);
		await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(1));
		await expect(saveRequest).toHaveBeenCalledWith({
			subject: `${draft.subject}!!`,
			body_html: draft.body_html,
			variables: draft.variables,
		});
		await expect(canvas.queryByText(CHANGED_ELSEWHERE)).toBeNull();
	},
};

export const AnEditBeforeTheReloadCanGiveWayToANewerVersion: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const answerReads = await typeBeforeTheReload(canvas, {
			draft: colleaguesDraft,
		});
		answerReads();
		await userEvent.click(
			await canvas.findByRole("button", { name: "Discard my changes" }),
		);
		const subject = canvas.getByRole("textbox", { name: "Subject" });
		await expect(subject).toHaveValue(colleaguesDraft.subject);
		await expect(canvas.queryByText(CHANGED_ELSEWHERE)).toBeNull();
		await afterTheDelayedSave();
		await expect(saveRequest).not.toHaveBeenCalled();
		await userEvent.type(subject, "!");
		await waitFor(() => expect(saveRequest).toHaveBeenCalled(), {
			timeout: 3000,
		});
		await expect(saveRequest).toHaveBeenCalledWith({
			subject: `${colleaguesDraft.subject}!`,
			body_html: colleaguesDraft.body_html,
			variables: draft.variables,
		});
	},
};

/** Edits that wait are not saved on leaving, so the person decides. */
export const LeavingBeforeTheReloadAsksAboutTheEdit: Story = {
	args: { leavable: true, path: `/products/email/templates/${template.id}` },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const answerReads = await typeBeforeTheReload(canvas, {
			draft: colleaguesDraft,
		});
		const list = () => canvas.getByRole("link", { name: "Templates" });
		await userEvent.click(list());
		const question = await screen.findByRole("alertdialog", {
			name: "Leave without saving?",
		});
		await userEvent.click(
			within(question).getByRole("button", { name: "Stay" }),
		);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await expect(canvas.getByRole("textbox", { name: "Subject" })).toHaveValue(
			`${draft.subject}!`,
		);
		answerReads();
		await canvas.findByText(CHANGED_ELSEWHERE);
		await userEvent.click(list());
		await userEvent.click(
			await screen.findByRole("button", { name: "Discard and leave" }),
		);
		await waitFor(() =>
			expect(canvas.queryByRole("link", { name: "Templates" })).toBeNull(),
		);
		await userEvent.click(
			canvas.getByRole("button", { name: "Leave the template" }),
		);
		await afterTheDelayedSave();
		await expect(saveRequest).not.toHaveBeenCalled();
	},
};

/** Opened again while the save made on leaving is still sent, the page keeps that text and calls it no change from elsewhere. */
export const AnEditWhileTheSaveOnLeavingIsSent: Story = {
	args: { leavable: true },
	parameters: {
		initialDraft: {
			variables: [
				{
					name: "items",
					type: EmailVariableType.LIST,
					items: { type: EmailVariableType.OBJECT, properties: [] },
				},
			],
		},
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		let answerSave = () => {};
		saveAnswer = new Promise((resolve) => {
			answerSave = resolve;
		});
		await userEvent.type(
			await canvas.findByRole("textbox", { name: "Subject" }),
			"!",
		);
		await leaveAndReturn(canvas);
		await waitFor(() =>
			expect(canvas.getByRole("button", { name: "Publish" })).toBeEnabled(),
		);
		const subject = canvas.getByRole("textbox", { name: "Subject" });
		await expect(subject).toHaveValue(`${draft.subject}!`);
		await userEvent.type(subject, "?");
		answerSave();
		await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(2), {
			timeout: 3000,
		});
		await expect(saveRequest).toHaveBeenLastCalledWith(
			expect.objectContaining({ subject: `${draft.subject}!?` }),
		);
		await expect(canvas.queryByText(CHANGED_ELSEWHERE)).toBeNull();
	},
};

/** The name is saved by itself too, so it waits in the same way. */
export const ARenameBeforeTheReloadReplacesNoNewerName: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const answerReads = await typeBeforeTheReload(canvas, {
			template: { name: "Renamed by a colleague" },
		});
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Template name" }),
			"!",
		);
		await afterTheDelayedSave();
		await expect(renameRequest).not.toHaveBeenCalled();
		answerReads();
		await expect(await canvas.findByText(CHANGED_ELSEWHERE)).toBeVisible();
		await expect(canvas.getByText(/“Renamed by a colleague”/)).toBeVisible();
		await userEvent.click(
			canvas.getByRole("button", { name: "Keep my changes" }),
		);
		await waitFor(() =>
			expect(renameRequest).toHaveBeenCalledWith({ name: "Welcome email!" }),
		);
		await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(1));
	},
};

/** The copy of the last visit may be old. A reload that failed says so, and nothing is saved over it. */
export const AFailedReloadSavesNothing: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const answerReads = await typeBeforeTheReload(canvas, {
			failNextRead: { draft: 503 },
		});
		answerReads();
		await expect(
			await canvas.findByText(
				"Changes are not saved until the template loads again",
			),
		).toBeVisible();
		await afterTheDelayedSave();
		await expect(saveRequest).not.toHaveBeenCalled();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(1));
		await expect(saveRequest).toHaveBeenCalledWith(
			expect.objectContaining({ subject: `${draft.subject}!` }),
		);
		await expect(
			canvas.queryByText(
				"Changes are not saved until the template loads again",
			),
		).toBeNull();
	},
};

/** A slow rename must not land after the one that replaced it. */
export const RenamesAreSentInOrder: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		let answerRename = () => {};
		renameAnswer = new Promise<void>((resolve) => {
			answerRename = resolve;
		});
		const name = await canvas.findByRole("textbox", { name: "Template name" });
		await userEvent.type(name, " one");
		await waitFor(() => expect(renameRequest).toHaveBeenCalledOnce(), {
			timeout: 3000,
		});
		await userEvent.type(name, " two");
		await new Promise((resolve) => setTimeout(resolve, 1200));
		await expect(renameRequest).toHaveBeenCalledOnce();
		answerRename();
		await waitFor(() =>
			expect(renameRequest).toHaveBeenLastCalledWith({
				name: "Welcome email one two",
			}),
		);
		await expect(name).toHaveValue("Welcome email one two");
	},
};

/** The preview tab goes away when the window grows to two columns. */
export const WideningTheWindowLeavesNoEmptyEditor: Story = {
	beforeEach: () => {
		const original = window.matchMedia;
		window.matchMedia = (query) => {
			if (query !== "(min-width: 1280px)") return original(query);
			return Object.assign(widthChanges, {
				matches: isWide,
				media: query,
			}) as unknown as MediaQueryList;
		};
		return () => {
			window.matchMedia = original;
			isWide = false;
		};
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(await canvas.findByRole("tab", { name: "Preview" }));
		await expect(await canvas.findByTitle("Email preview")).toBeVisible();
		isWide = true;
		widthChanges.dispatchEvent(new Event("change"));
		await waitFor(() =>
			expect(canvas.queryByRole("tab", { name: "Preview" })).toBeNull(),
		);
		await expect(canvas.getByRole("tab", { name: "Content" })).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await expect(
			canvas.getByRole("textbox", { name: "Subject" }),
		).toBeVisible();
	},
};

/** Back at once, before the delayed save would have run, nothing typed is missing. */
export const LeavingSavesTheEditAtOnce: Story = {
	args: { leavable: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const subject = await canvas.findByRole("textbox", { name: "Subject" });
		await userEvent.clear(subject);
		await userEvent.type(subject, "Hello again");
		await expect(saveRequest).not.toHaveBeenCalled();
		await leaveAndReturn(canvas);
		const reopened = await canvas.findByRole("textbox", { name: "Subject" });
		await expect(reopened).toHaveValue("Hello again");
		await userEvent.type(reopened, " and again");
		await waitFor(
			() =>
				expect(saveRequest).toHaveBeenLastCalledWith(
					expect.objectContaining({ subject: "Hello again and again" }),
				),
			{ timeout: 3000 },
		);
	},
};

/** Without its draft the editor would be empty, and the first letter typed would save it empty. */
export const FailedDraftOpensNoEditor: Story = {
	parameters: { failFirstRead: { draft: 500 } },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The email template did not load"),
		).toBeVisible();
		await expect(canvas.queryByRole("textbox")).toBeNull();
		await expect(canvas.queryByRole("button", { name: "Publish" })).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		const subject = await canvas.findByRole("textbox", { name: "Subject" });
		await expect(subject).toHaveValue(draft.subject);
		await expect(saveRequest).not.toHaveBeenCalled();
		await userEvent.type(subject, "!");
		await waitFor(() => expect(saveRequest).toHaveBeenCalled(), {
			timeout: 3000,
		});
		await expect(saveRequest).toHaveBeenCalledWith({
			subject: `${draft.subject}!`,
			body_html: draft.body_html,
			variables: draft.variables,
		});
	},
};

/** A template that could not be read is not a deleted one, and can be read again. */
export const FailedTemplateIsNotADeletedOne: Story = {
	parameters: { failFirstRead: { template: 500 } },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The email template did not load"),
		).toBeVisible();
		await expect(canvas.queryByText("Template not found")).toBeNull();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(
			await canvas.findByRole("textbox", { name: "Template name" }),
		).toHaveValue(template.name);
	},
};

export const MissingTemplate: Story = {
	parameters: { failFirstRead: { template: 404, draft: 404 } },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("Template not found")).toBeVisible();
		await expect(
			canvas.queryByRole("button", { name: "Try again" }),
		).toBeNull();
	},
};

/** A list of integrations that did not load does not say that there is no SMTP integration. */
export const FailedIntegrationsLeaveTheTestSendOpen: Story = {
	parameters: { failIntegrations: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			await canvas.findByRole("button", { name: "Send test" }),
		);
		await expect(
			await screen.findByRole("dialog", { name: "Send test email" }),
		).toBeVisible();
	},
};

/** Without an answer there is no message from Anchor, and the browser's own words say nothing to a person. */
export const LostConnectionWhilePublishing: Story = {
	parameters: { losePublish: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			await canvas.findByRole("button", { name: "Publish" }),
		);
		await expect(
			await canvas.findByText("Check your connection and try again."),
		).toBeVisible();
		await expect(canvas.queryByText(/fetch/)).toBeNull();
	},
};

/** Nobody presses a button to send these again, so they wait and go out once. */
export const EditsMadeOfflineAreSavedOnReturn: Story = {
	beforeEach: () => () => onlineManager.setOnline(true),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const subject = await canvas.findByRole("textbox", { name: "Subject" });
		onlineManager.setOnline(false);
		await userEvent.type(subject, "!");
		await userEvent.type(
			canvas.getByRole("textbox", { name: "Template name" }),
			"!",
		);
		await new Promise((resolve) => setTimeout(resolve, 1200));
		await expect(saveRequest).not.toHaveBeenCalled();
		await expect(renameRequest).not.toHaveBeenCalled();
		onlineManager.setOnline(true);
		await waitFor(() => expect(renameRequest).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(saveRequest).toHaveBeenCalledTimes(1));
		await expect(saveRequest).toHaveBeenCalledWith({
			subject: `${draft.subject}!`,
			body_html: draft.body_html,
			variables: draft.variables,
		});
	},
};
