import {
	OrganizationLicenseSortField,
	type OrganizationLicenseSummaryResponse,
	OrganizationStatus,
	SortDirection,
	client,
} from "@/client";
import {
	getLicenseSchemaQueryKey,
	searchOrganizationLicensesQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { allLicenseTemplatesQueryKey } from "@/hooks/useAllLicenseTemplates";
import { StoryQuery } from "@/lib/storybook/story-query";
import { StoryRouter } from "@/lib/storybook/story-router";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";
import { OrganizationLicenseDatatable } from "./OrganizationLicenseDatatable";

const path = { product_id: "prd_test" };
const timestamps = {
	created_at: "2026-08-16T17:27:00Z",
	updated_at: "2026-08-16T17:27:00Z",
};
const standard = {
	organization_id: "org_standard",
	organization_name: "Northstar",
	license: {
		...timestamps,
		id: "lic_standard",
		product_id: path.product_id,
		organization_id: "org_standard",
		organization_status: OrganizationStatus.ORGANIZATION_STATUS_ACTIVE,
		template_id: "ltpl_enterprise",
		instantiated_at: timestamps.created_at,
		values: { max_flows: 10000, sso: true },
		adjusted_fields: [],
	},
} satisfies OrganizationLicenseSummaryResponse;
const items: OrganizationLicenseSummaryResponse[] = [
	{
		...standard,
		organization_id: "org_custom",
		organization_name: "Acme Studio",
		license: {
			...standard.license,
			values: { max_flows: 20000, sso: false },
			adjusted_fields: ["max_flows", "sso"],
		},
	},
	standard,
	{
		...standard,
		organization_id: "org_pinned",
		organization_name: "Orbit Labs",
		license: { ...standard.license, adjusted_fields: ["max_flows"] },
	},
	{
		...standard,
		organization_id: "org_drift",
		organization_name: "Summit",
		license: { ...standard.license, values: { max_flows: 9000, sso: true } },
	},
	{ organization_id: "org_new", organization_name: "New organization" },
	{
		...standard,
		organization_id: "org_unlisted",
		organization_name: "Tundra",
		license: { ...standard.license, template_id: "ltpl_unlisted" },
	},
];

function TableHarness() {
	const [queryClient] = useState(() => {
		const client = new QueryClient({
			defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
		});
		client.setQueryData(getLicenseSchemaQueryKey({ path }), { fields: [] });
		client.setQueryData(allLicenseTemplatesQueryKey(path.product_id), {
			items: [
				{
					...timestamps,
					id: "ltpl_enterprise",
					product_id: path.product_id,
					name: "Enterprise",
					status: "ACTIVE",
					values: standard.license.values,
				},
			],
		});
		client.setQueryData(
			searchOrganizationLicensesQueryKey({
				path,
				body: {
					pagination: { limit: 20, offset: 0 },
					sort_by: OrganizationLicenseSortField.ORGANIZATION_NAME,
					sort_direction: SortDirection.ASC,
				},
			}),
			{ items, total: items.length },
		);
		return client;
	});
	return (
		<StoryRouter>
			<QueryClientProvider client={queryClient}>
				<OrganizationLicenseDatatable productId={path.product_id} />
			</QueryClientProvider>
		</StoryRouter>
	);
}

const meta = {
	title: "License/OrganizationLicenseDatatable",
	component: TableHarness,
	parameters: { layout: "padded" },
} satisfies Meta<typeof TableHarness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CustomValues: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText("Acme Studio")).toBeVisible();
		await expect(canvas.queryByText("Adjusted")).not.toBeInTheDocument();
		const customLink = canvas.getByRole("link", {
			name: "Acme Studio: 2 custom fields. Open license details",
		});
		await expect(customLink).toBeVisible();
		await expect(customLink).toHaveAttribute(
			"href",
			"/organizations/license/org_custom",
		);
		await expect(
			canvas.getByRole("link", {
				name: "Orbit Labs: 1 custom field. Open license details",
			}),
		).toBeVisible();
		await expect(canvas.getByText("Matches")).toBeVisible();
		await expect(canvas.getByText("Differs from template")).toBeVisible();
		await expect(canvas.getByText("No license")).toBeVisible();
		await expect(canvas.getByText("Unknown tier")).toBeVisible();
		await expect(canvas.queryByText(/ltpl_/)).toBeNull();
		customLink.focus();
		await expect(customLink).toHaveFocus();
		customLink.blur();
	},
};

const customers: OrganizationLicenseSummaryResponse[] = Array.from(
	{ length: 40 },
	(_, index) => ({
		organization_id: `org_${index + 1}`,
		organization_name: `Customer ${index + 1}`,
		license: { ...standard.license, template_id: "ltpl_enterprise" },
	}),
);
const migrationRequest = fn();

function mockCustomers({ failTiersOnce = false } = {}) {
	let tiersFail = failTiersOnce;
	migrationRequest.mockClear();
	const previous = client.getConfig();
	client.setConfig({
		baseUrl: window.location.origin,
		fetch: async (request) => {
			if (!(request instanceof Request)) throw new Error("Expected Request");
			const path = new URL(request.url).pathname;
			if (path.endsWith("/licensing/schema"))
				return Response.json({ fields: [] });
			if (path.endsWith("/licensing/templates/search")) {
				if (tiersFail) {
					tiersFail = false;
					return new Response(null, { status: 503 });
				}
				return Response.json({
					items: [
						{
							...timestamps,
							id: "ltpl_enterprise",
							product_id: path.split("/")[3],
							name: "Enterprise",
							status: "ACTIVE",
							values: {},
						},
					],
				});
			}
			const body = await request.json();
			if (path.endsWith("/organization-licenses/migrate")) {
				migrationRequest(body);
				return Response.json({
					template_id: body.template_id,
					migrated_at: timestamps.created_at,
					count: 1,
					changed: 0,
					unchanged: 1,
					failed: 0,
					results: [],
				});
			}
			const sorted =
				body.sort_direction === SortDirection.DESC
					? [...customers].reverse()
					: customers;
			const { offset, limit } = body.pagination;
			return Response.json({
				items: sorted.slice(offset, offset + limit),
				total: customers.length,
			});
		},
	});
	return () => client.setConfig(previous);
}

/**
 * A tick names an organization, not a place in the page: paging or sorting
 * drops it, so a run never reaches an organization the operator did not see
 * ticked, and the dialog names each one before the run.
 */
export const SelectionNamesOrganizationsAcrossPages: Story = {
	beforeEach: () => mockCustomers(),
	render: () => (
		<StoryRouter>
			<StoryQuery>
				<OrganizationLicenseDatatable productId={path.product_id} />
			</StoryQuery>
		</StoryRouter>
	),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const tick = async (name: string) =>
			userEvent.click(
				within(
					await canvas.findByRole("row", { name: new RegExp(name) }),
				).getByRole("checkbox"),
			);
		const ticked = () =>
			canvas.queryAllByRole("checkbox", { name: "Select row", checked: true });

		await tick("Customer 1 ");
		await expect(ticked()).toHaveLength(1);
		await userEvent.click(canvas.getByRole("button", { name: "Next page" }));
		await canvas.findByText("Customer 21");
		await expect(ticked()).toHaveLength(0);

		await tick("Customer 22 ");
		await userEvent.dblClick(
			canvas.getByRole("button", { name: "Organization" }),
		);
		await waitFor(() =>
			expect(canvas.queryByText("Customer 22")).not.toBeInTheDocument(),
		);
		await expect(ticked()).toHaveLength(0);

		await canvas.findByText("Customer 20");
		await tick("Customer 20 ");
		await userEvent.click(
			canvas.getByRole("button", { name: /^Move 1 to another tier/ }),
		);
		const dialog = within(
			await screen.findByRole("dialog", { name: "Move 1 organization" }),
		);
		await expect(dialog.getByText("Customer 20")).toBeVisible();
		await userEvent.click(
			dialog.getByRole("combobox", { name: "Move to tier" }),
		);
		await userEvent.click(
			await screen.findByRole("option", { name: "Enterprise" }),
		);
		await userEvent.click(
			dialog.getByRole("button", { name: "Move 1 organization" }),
		);
		await waitFor(() =>
			expect(migrationRequest).toHaveBeenCalledWith(
				expect.objectContaining({ organization_ids: ["org_20"] }),
			),
		);
		await userEvent.click(await screen.findByRole("button", { name: "Done" }));
		await expect(ticked()).toHaveLength(0);
	},
};

/** Without the tiers there is nothing to move onto, and the reason is on the page. */
export const FailedTiersCanBeReadAgain: Story = {
	...SelectionNamesOrganizationsAcrossPages,
	beforeEach: () => mockCustomers({ failTiersOnce: true }),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText("The tiers did not load"),
		).toBeVisible();
		await expect(
			canvas.getByRole("button", { name: /to another tier/ }),
		).toBeDisabled();
		await expect(canvas.queryAllByText(/^ltpl_/)).toHaveLength(0);
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await waitFor(() =>
			expect(
				canvas.getByRole("button", { name: /to another tier/ }),
			).toBeEnabled(),
		);
		await expect(canvas.queryByText("The tiers did not load")).toBeNull();
	},
};
