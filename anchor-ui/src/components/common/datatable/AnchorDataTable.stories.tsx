import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";

import { StatusBadge } from "@/components/common/StatusBadge";

import { AnchorDataTable } from "./AnchorDataTable";

type ApiKey = {
	id: string;
	name: string;
	status: string;
	lastUsed: string;
};

const columns: ColumnDef<ApiKey, string>[] = [
	{ accessorKey: "name", header: "Name" },
	{
		accessorKey: "status",
		header: "Status",
		cell: ({ row }) => <StatusBadge>{row.original.status}</StatusBadge>,
	},
	{ accessorKey: "lastUsed", header: "Last used" },
];

const clickableColumns: ColumnDef<ApiKey, string>[] = [
	...columns,
	{
		id: "actions",
		header: "Actions",
		cell: () => <button type="button">Other action</button>,
	},
];

const rows: ApiKey[] = [
	{
		id: "key_01",
		name: "checkout-prod",
		status: "ACTIVE",
		lastUsed: "2 minutes ago",
	},
	{
		id: "key_02",
		name: "checkout-staging",
		status: "ACTIVE",
		lastUsed: "3 days ago",
	},
	{ id: "key_03", name: "legacy-import", status: "REVOKED", lastUsed: "never" },
];

const meta = {
	title: "Common/AnchorDataTable",
	component: AnchorDataTable<ApiKey>,
	tags: ["autodocs"],
	args: {
		columns,
		data: rows,
		total: rows.length,
		pagination: { pageIndex: 0, pageSize: 10 },
		onPaginationChange: () => {},
		sorting: [],
		onSortingChange: () => {},
	},
	parameters: {
		layout: "padded",
	},
} satisfies Meta<typeof AnchorDataTable<ApiKey>>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	args: { onPaginationChange: fn() },
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("columnheader", { name: "Name" }),
		).toBeInTheDocument();
		await expect(canvas.getByText("checkout-prod")).toBeInTheDocument();
		await expect(canvas.getByText("legacy-import")).toBeInTheDocument();
		await userEvent.click(
			canvas.getByRole("combobox", { name: "Rows per page" }),
		);
		const pageSizeOptions = await screen.findByRole("listbox");
		await expect(pageSizeOptions).toBeVisible();
		await userEvent.click(
			within(pageSizeOptions).getByRole("option", { name: "Show 20" }),
		);
		await expect(args.onPaginationChange).toHaveBeenCalledWith({
			pageIndex: 0,
			pageSize: 20,
		});
		await waitFor(() =>
			expect(screen.queryByRole("listbox")).not.toBeInTheDocument(),
		);
	},
};

export const ClickableRows: Story = {
	args: {
		columns: clickableColumns,
		onRowClick: fn(),
		isRowClickable: (row: ApiKey) => row.id !== "key_03",
	},
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		const activeRow = canvas.getByRole("row", { name: /checkout-prod/ });
		const inactiveRow = canvas.getByRole("row", { name: /legacy-import/ });

		await expect(activeRow).toHaveStyle({ cursor: "pointer" });
		await expect(inactiveRow).not.toHaveStyle({ cursor: "pointer" });

		await userEvent.click(within(activeRow).getByText("checkout-prod"));
		await expect(args.onRowClick).toHaveBeenCalledWith(rows[0]);

		await userEvent.click(
			within(activeRow).getByRole("button", { name: "Other action" }),
		);
		await userEvent.click(
			within(activeRow).getByRole("checkbox", { name: "Select row" }),
		);
		await userEvent.click(canvas.getByText("legacy-import"));
		await expect(args.onRowClick).toHaveBeenCalledTimes(1);
	},
};

export const ReadOnlyRows: Story = {
	args: {
		isRowClickable: () => true,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		for (const row of rows) {
			await expect(
				canvas.getByRole("row", { name: new RegExp(row.name) }),
			).not.toHaveStyle({ cursor: "pointer" });
		}
		await userEvent.click(canvas.getByText("checkout-prod"));
		await userEvent.click(
			canvas.getAllByRole("checkbox", { name: "Select row" })[0],
		);
		await expect(
			canvas.getAllByRole("checkbox", { name: "Select row" })[0],
		).toHaveAttribute("aria-checked", "true");
	},
};

/**
 * The loading state replaces rows with skeletons. Asserting "no data leaked
 * through" matters more than the skeleton count — a table that shows stale rows
 * while refetching reads as fresh data to the user.
 */
export const Loading: Story = {
	args: {
		loading: true,
		data: [],
		total: 0,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.queryByText("checkout-prod")).not.toBeInTheDocument();
		await expect(canvas.getByRole("table")).toBeInTheDocument();
	},
};

/**
 * Nothing exists yet. Distinct from the filtered-empty story below: this one
 * offers no "clear" action, because there is nothing applied to clear.
 */
export const Empty: Story = {
	args: {
		data: [],
		total: 0,
		resourceName: "API keys",
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText("No API keys yet")).toBeInTheDocument();
		await expect(
			canvas.queryByRole("button", { name: /^Clear/ }),
		).not.toBeInTheDocument();
	},
};

/**
 * Empty *because the user narrowed the view*. The copy names what was applied
 * and the recovery button performs exactly that — clearing the search puts the
 * user back where results exist.
 */
export const EmptyAfterSearch: Story = {
	args: {
		data: [],
		total: 0,
		resourceName: "API keys",
		fullTextSearch: "zzzz",
		onFullTextSearchChange: fn(),
	},
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByText("No API keys match your search"),
		).toBeInTheDocument();
		await userEvent.click(canvas.getByRole("button", { name: "Clear search" }));
		await expect(args.onFullTextSearchChange).toHaveBeenCalledWith("");
	},
};

/**
 * A failed load with nothing to fall back on. The point of the state is that it
 * cannot be mistaken for an empty list, so assert both halves: the failure is
 * named, and the "you have none" copy is absent.
 */
export const LoadError: Story = {
	args: {
		data: [],
		total: 0,
		resourceName: "API keys",
		error: {
			errors: [{ code: "UNAVAILABLE", message: "API keys are unavailable" }],
		},
		onRetry: fn(),
	},
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByText("Couldn’t load API keys"),
		).toBeInTheDocument();
		await expect(
			canvas.getByText("API keys are unavailable."),
		).toBeInTheDocument();
		await expect(canvas.queryByText("No API keys yet")).not.toBeInTheDocument();
		await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
		await expect(args.onRetry).toHaveBeenCalled();
	},
};

/**
 * A refetch failed while previously-loaded rows are still on screen. Those rows
 * are the most valuable thing here, so they stay; the failure is reported
 * alongside them rather than replacing them.
 */
export const RefreshErrorKeepsRows: Story = {
	args: {
		resourceName: "API keys",
		error: new Error("Failed to fetch"),
		onRetry: fn(),
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText("checkout-prod")).toBeInTheDocument();
		await expect(
			canvas.getByText(/Couldn’t refresh API keys/),
		).toBeInTheDocument();
		await expect(
			canvas.queryByText("Couldn’t load API keys"),
		).not.toBeInTheDocument();
	},
};

/** Reads the tick state of every row checkbox, in row order. */
const selectionState = (canvasElement: HTMLElement) =>
	within(canvasElement)
		.getAllByRole("checkbox", { name: "Select row" })
		.map((box) => box.getAttribute("aria-checked"));

/**
 * The header checkbox and the header menu are two controls, not one.
 *
 * They used to be a single `DropdownMenuTrigger` rendered *as* the `Checkbox`,
 * and neither half worked. This pins the checkbox half: ticking it selects every
 * row on the page, unticking it clears them. What blocked that was not the
 * merged trigger but the header cell around it — an unsortable column was
 * wrapped in a `disabled` button, and a disabled button eats clicks meant for
 * anything inside it.
 */
export const SelectAllTogglesPage: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		await expect(selectionState(canvasElement)).toEqual([
			"true",
			"true",
			"true",
		]);

		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		await expect(selectionState(canvasElement)).toEqual([
			"false",
			"false",
			"false",
		]);
	},
};

/**
 * And this pins the menu half — the scope choices the checkbox alone cannot
 * express. THIS is what the merged trigger/checkbox broke: a `Menu.Trigger`
 * rendered as a `Checkbox` never opens its menu, clickable or not. It needs a
 * trigger of its own.
 */
export const SelectAllMenuOpens: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await userEvent.click(
			canvas.getByRole("button", { name: "Selection options" }),
		);

		await userEvent.click(
			await screen.findByRole("menuitem", { name: "All in current page" }),
		);

		await expect(selectionState(canvasElement)).toEqual([
			"true",
			"true",
			"true",
		]);
	},
};

/**
 * "All matching" names one query. A new search is another query, so keeping the
 * selection would apply an action to rows the user never chose.
 */
export const NewSearchClearsAllMatching: Story = {
	args: {
		total: 150,
		onSelectionChange: fn(),
	},
	render: (args) => {
		const [search, setSearch] = useState("");
		return (
			<AnchorDataTable
				{...args}
				fullTextSearch={search}
				onFullTextSearchChange={setSearch}
			/>
		);
	},
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			canvas.getByRole("button", { name: "Selection options" }),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "All matching query" }),
		);
		await waitFor(() =>
			expect(args.onSelectionChange).toHaveBeenLastCalledWith("all-matching"),
		);

		await userEvent.type(canvas.getByPlaceholderText("Search..."), "prod");
		await waitFor(() =>
			expect(args.onSelectionChange).toHaveBeenLastCalledWith([]),
		);
		await expect(
			canvas.getByRole("checkbox", { name: "Select all" }),
		).toHaveAttribute("aria-checked", "false");
	},
};

export const SelectAllMatchingServerQuery: Story = {
	args: {
		total: 150,
		onSelectionChange: fn(),
	},
	render: (args) => {
		const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 3 });
		const data =
			pagination.pageIndex === 0
				? rows
				: rows.map((row) => ({
						...row,
						id: `next-${row.id}`,
						name: `next-${row.name}`,
					}));
		return (
			<AnchorDataTable
				{...args}
				data={data}
				pagination={pagination}
				onPaginationChange={setPagination}
			/>
		);
	},
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getAllByRole("checkbox", { name: "Select row" }),
		).toHaveLength(3);
		await userEvent.click(
			canvas.getByRole("button", { name: "Selection options" }),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "All matching query" }),
		);
		await waitFor(() =>
			expect(args.onSelectionChange).toHaveBeenLastCalledWith("all-matching"),
		);
		await expect(
			canvas.getByRole("checkbox", { name: "Select all" }),
		).toHaveAttribute("aria-checked", "true");

		await userEvent.click(canvas.getByRole("button", { name: "Next page" }));
		await expect(await canvas.findByText("next-checkout-prod")).toBeVisible();
		await waitFor(() =>
			expect(args.onSelectionChange).toHaveBeenLastCalledWith("all-matching"),
		);
		await expect(
			canvas.getByRole("checkbox", { name: "Select all" }),
		).toHaveAttribute("aria-checked", "true");

		await userEvent.click(
			canvas.getByRole("button", { name: "Selection options" }),
		);
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "None" }),
		);
		await waitFor(() =>
			expect(args.onSelectionChange).toHaveBeenLastCalledWith([]),
		);
		await expect(
			canvas.getByRole("checkbox", { name: "Select all" }),
		).toHaveAttribute("aria-checked", "false");
	},
};

/**
 * Selecting ONE row sticks, and gets reported.
 *
 * The row checkbox used to call `row.toggleSelected(value)` and then
 * `setSelectAllMode("none")`. From a cleared table that was a no-op write —
 * React bails out of a same-value `setState`, the effect never re-ran, and the
 * tick survived by accident. What did NOT survive is the report: the caller was
 * only ever told about a selection by that effect, so an individually picked row
 * left `onSelectionChange` stuck on its mount-time `[]`. The `toggleSelected`
 * assertion is a regression guard; the `onSelectionChange` one is the defect.
 */
export const RowSelectionSticks: Story = {
	args: {
		onSelectionChange: fn(),
	},
	play: async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);

		await userEvent.click(
			canvas.getAllByRole("checkbox", { name: "Select row" })[0],
		);

		await expect(selectionState(canvasElement)).toEqual([
			"true",
			"false",
			"false",
		]);
		await expect(canvas.getByText("1 selected on this page")).toBeVisible();
		await expect(args.onSelectionChange).toHaveBeenLastCalledWith([rows[0]]);
	},
};

/**
 * Deselecting one row out of a whole-page selection keeps the rest. This is the
 * case the old "none"-means-both state machine could not express at all: the
 * moment any row checkbox moved, every row was cleared.
 */
export const RowDeselectionKeepsTheRest: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		await userEvent.click(
			canvas.getAllByRole("checkbox", { name: "Select row" })[1],
		);

		await expect(selectionState(canvasElement)).toEqual([
			"true",
			"false",
			"true",
		]);
		await expect(canvas.getByText("2 selected on this page")).toBeVisible();
	},
};

/**
 * Cells survive a selection change instead of being remounted.
 *
 * The column array handed to `useReactTable` used to be rebuilt inline on every
 * render, so `flexRender` handed React a brand new component type each time and
 * every header and cell subtree unmounted — on each selection toggle, and on
 * each keystroke in the search box. A node captured before a click ended up
 * detached, still reading `aria-checked="false"` while the live table showed the
 * row selected. Holding the reference across the click is the assertion: it only
 * passes while the column definitions stay referentially stable.
 */
export const SelectionDoesNotRemountCells: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		const firstRowCheckbox = canvas.getAllByRole("checkbox", {
			name: "Select row",
		})[0];
		await userEvent.click(firstRowCheckbox);

		await expect(firstRowCheckbox).toBeInTheDocument();
		await expect(firstRowCheckbox).toHaveAttribute("aria-checked", "true");
		await expect(
			canvas.getAllByRole("checkbox", { name: "Select row" })[0],
		).toBe(firstRowCheckbox);
	},
};

export const SelectionDisabled: Story = {
	args: {
		enableRowSelection: false,
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.queryAllByRole("checkbox")).toHaveLength(0);
	},
};

/**
 * Full-text search is controlled by the caller — the table only reports what
 * was typed and never filters locally, so the route stays the single source of
 * truth for what the server was asked for.
 */
export const WithSearch: Story = {
	args: {
		fullTextSearch: "",
		fullTextSearchPlaceHolder: "Search keys...",
		onFullTextSearchChange: () => {},
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByPlaceholderText("Search keys..."),
		).toBeInTheDocument();
	},
};

/** A filter that knows its options shows every one, also past the first hundred. */
export const FilterWithManyOptions: Story = {
	args: {
		filters: [
			{
				key: "tier",
				label: "Tier",
				type: "select",
				value: [],
				options: Array.from({ length: 101 }, (_, index) => ({
					label: `tier-${index + 1}`,
					value: `tier-${index + 1}`,
				})),
			},
		],
		onFiltersChange: fn(),
	},
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Tier" }),
		);
		await userEvent.click(
			await screen.findByRole("checkbox", { name: "tier-101" }),
		);
		await expect(args.onFiltersChange).toHaveBeenCalledWith({
			tier: ["tier-101"],
		});
	},
};

/** Many long choices stay inside the toolbar: the button is cut, and its name still says them all. */
export const FilterWithLongChoices: Story = {
	args: {
		filters: [
			{
				key: "email",
				label: "Email",
				type: "select",
				value: Array.from(
					{ length: 6 },
					(_, index) => `a.very.long.local.part.${index}@customer.example.com`,
				),
				options: [],
			},
		],
		onFiltersChange: fn(),
	},
	play: async ({ canvasElement }) => {
		const filter = within(canvasElement).getByRole("button", {
			name: /^Email: .*part\.0@.*part\.5@customer\.example\.com$/,
		});
		await expect(filter.getBoundingClientRect().width).toBeLessThanOrEqual(400);
	},
};

export const ColumnsMenuShowsHeaders: Story = {
	play: async ({ canvasElement }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Columns" }),
		);
		await expect(
			await screen.findByRole("menuitemcheckbox", { name: "Last used" }),
		).toBeVisible();
	},
};

const bulkRun = fn().mockResolvedValue(undefined);
const bulkArgs = {
	getRowId: (row: ApiKey) => row.id,
	getRowLabel: (row: ApiKey) => row.name,
	bulkActions: [
		{
			id: "delete",
			label: "Delete selected",
			description:
				"This permanently deletes the selected API keys and revokes their access.",
			destructive: true,
			removesRows: true,
			run: bulkRun,
		},
	],
};

function recordConfirmButtonNames() {
	const names = new Set<string>();
	const record = () => {
		const buttons = document.querySelectorAll('[role="alertdialog"] button');
		const confirm = buttons[buttons.length - 1];
		if (confirm) names.add(confirm.textContent ?? "");
	};
	const observer = new MutationObserver(record);
	observer.observe(document.body, {
		subtree: true,
		childList: true,
		characterData: true,
	});
	return () => {
		observer.disconnect();
		return [...names];
	};
}

async function openBulkDelete(canvasElement: HTMLElement) {
	await userEvent.click(
		within(canvasElement).getByRole("button", { name: "Bulk actions" }),
	);
	await userEvent.click(
		await screen.findByRole("menuitem", { name: "Delete selected" }),
	);
	return within(await screen.findByRole("alertdialog"));
}

export const BulkDeleteSelectedRows: Story = {
	args: { ...bulkArgs, total: 150 },
	beforeEach: () => {
		bulkRun.mockReset().mockResolvedValue(undefined);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(
			canvas.getByRole("button", { name: "Bulk actions" }),
		).toBeDisabled();
		await userEvent.click(
			canvas.getAllByRole("checkbox", { name: "Select row" })[0],
		);
		await userEvent.click(
			canvas.getAllByRole("checkbox", { name: "Select row" })[1],
		);
		let dialog = await openBulkDelete(canvasElement);
		await expect(dialog.getByText("checkout-prod")).toBeVisible();
		await expect(dialog.getByText("checkout-staging")).toBeVisible();
		await expect(dialog.queryByText("legacy-import")).not.toBeInTheDocument();
		await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
		await expect(bulkRun).not.toHaveBeenCalled();
		dialog = await openBulkDelete(canvasElement);
		const stopRecording = recordConfirmButtonNames();
		await userEvent.click(
			dialog.getByRole("button", { name: "Delete selected" }),
		);
		await expect(
			await canvas.findByText("2 succeeded. 0 failed."),
		).toBeVisible();
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);
		const confirmNames = stopRecording();
		await expect(confirmNames).toContain("Delete selected");
		await expect(confirmNames).not.toContain("");
		await expect(bulkRun).toHaveBeenCalledTimes(2);
		await expect(bulkRun).toHaveBeenNthCalledWith(1, rows[0]);
		await expect(bulkRun).toHaveBeenNthCalledWith(2, rows[1]);
		await expect(canvas.getByText("0 selected on this page")).toBeVisible();
	},
};

export const BulkDeletePageOnly: Story = {
	args: { ...bulkArgs, total: 150 },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			canvas.getByRole("button", { name: "Selection options" }),
		);
		await expect(
			screen.queryByRole("menuitem", { name: "All matching query" }),
		).not.toBeInTheDocument();
		await userEvent.click(
			await screen.findByRole("menuitem", { name: "All in current page" }),
		);
		await expect(canvas.getByText("3 selected on this page")).toBeVisible();
	},
};

const partialRun = fn();
export const BulkPartialFailureAndRetry: Story = {
	args: {
		...bulkArgs,
		bulkActions: [{ ...bulkArgs.bulkActions[0], run: partialRun }],
	},
	beforeEach: () => {
		partialRun
			.mockReset()
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce({
				errors: [{ code: "IN_USE", message: "Key is in use" }],
			})
			.mockResolvedValue(undefined);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		let dialog = await openBulkDelete(canvasElement);
		await userEvent.click(
			dialog.getByRole("button", { name: "Delete selected" }),
		);
		await expect(
			await canvas.findByText("2 succeeded. 1 failed."),
		).toBeVisible();
		await expect(
			canvas.getByText("checkout-staging: Key is in use"),
		).toBeVisible();
		await expect(canvas.getByText("1 selected on this page")).toBeVisible();
		await expect(selectionState(canvasElement)).toEqual([
			"false",
			"true",
			"false",
		]);
		dialog = await openBulkDelete(canvasElement);
		await userEvent.click(
			dialog.getByRole("button", { name: "Delete selected" }),
		);
		await expect(
			await canvas.findByText("1 succeeded. 0 failed."),
		).toBeVisible();
		await expect(partialRun).toHaveBeenCalledTimes(4);
		await expect(partialRun).toHaveBeenNthCalledWith(4, rows[1]);
	},
};

export const BulkSelectionClearsOnPageChange: Story = {
	args: bulkArgs,
	render: (args) => {
		const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 3 });
		return (
			<AnchorDataTable
				{...args}
				data={
					pagination.pageIndex === 0
						? rows
						: [{ ...rows[0], id: "key_04", name: "another-page" }]
				}
				total={4}
				pagination={pagination}
				onPaginationChange={setPagination}
			/>
		);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		await userEvent.click(canvas.getByRole("button", { name: "Next page" }));
		await expect(await canvas.findByText("another-page")).toBeVisible();
		await expect(canvas.getByText("0 selected on this page")).toBeVisible();
		await expect(
			canvas.getByRole("button", { name: "Bulk actions" }),
		).toBeDisabled();
	},
};

export const BulkSelectionUsesStableIds: Story = {
	args: bulkArgs,
	render: (args) => {
		const [data, setData] = useState(rows);
		return (
			<AnchorDataTable {...args} data={data}>
				<button type="button" onClick={() => setData([...rows].reverse())}>
					Refresh rows
				</button>
			</AnchorDataTable>
		);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			within(canvas.getByRole("row", { name: /checkout-prod/ })).getByRole(
				"checkbox",
				{ name: "Select row" },
			),
		);
		await userEvent.click(canvas.getByRole("button", { name: "Refresh rows" }));
		await expect(
			within(canvas.getByRole("row", { name: /checkout-prod/ })).getByRole(
				"checkbox",
				{ name: "Select row" },
			),
		).toHaveAttribute("aria-checked", "true");
		await expect(
			within(canvas.getByRole("row", { name: /legacy-import/ })).getByRole(
				"checkbox",
				{ name: "Select row" },
			),
		).toHaveAttribute("aria-checked", "false");
	},
};

export const BulkRespectsRowRestrictions: Story = {
	args: {
		...bulkArgs,
		bulkActions: [
			{
				...bulkArgs.bulkActions[0],
				isEligible: (row) => row.id !== rows[2].id,
			},
		],
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		await userEvent.click(canvas.getByRole("button", { name: "Bulk actions" }));
		await expect(
			await screen.findByRole("menuitem", { name: "Delete selected" }),
		).toHaveAttribute("aria-disabled", "true");
	},
};

const blockingRun = fn();
let finishFirstRequest: (() => void) | undefined;
export const BulkRunsSequentiallyAndLocksControls: Story = {
	args: {
		...bulkArgs,
		total: 150,
		bulkActions: [{ ...bulkArgs.bulkActions[0], run: blockingRun }],
	},
	beforeEach: () => {
		finishFirstRequest = undefined;
		blockingRun
			.mockReset()
			.mockImplementationOnce(
				() =>
					new Promise<void>((resolve) => {
						finishFirstRequest = resolve;
					}),
			)
			.mockResolvedValue(undefined);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			canvas.getAllByRole("checkbox", { name: "Select row" })[0],
		);
		await userEvent.click(
			canvas.getAllByRole("checkbox", { name: "Select row" })[1],
		);
		const nextPage = canvas.getByRole("button", { name: "Next page" });
		const dialog = await openBulkDelete(canvasElement);
		const alertDialog = screen.getByRole("alertdialog");
		await userEvent.dblClick(
			dialog.getByRole("button", { name: "Delete selected" }),
		);
		await expect(blockingRun).toHaveBeenCalledTimes(1);
		await expect(dialog.getByText("Processed 0 of 2")).toBeVisible();
		await expect(
			dialog.getByRole("button", { name: "Delete selected" }),
		).toHaveAttribute("aria-busy", "true");
		await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
		await expect(nextPage).toBeDisabled();
		finishFirstRequest?.();
		await expect(
			await canvas.findByText("2 succeeded. 0 failed."),
		).toBeVisible();
		await expect(blockingRun).toHaveBeenCalledTimes(2);
		await waitFor(() => expect(alertDialog).not.toBeInTheDocument());
	},
};

export const BulkSelectionClearsOnSearchAndProductChange: Story = {
	args: bulkArgs,
	render: (args) => {
		const [search, setSearch] = useState("");
		const [scope, setScope] = useState("first-product");
		return (
			<AnchorDataTable
				{...args}
				fullTextSearch={search}
				onFullTextSearchChange={setSearch}
				fullTextSearchPlaceHolder="Search keys"
				selectionScope={scope}
			>
				<button type="button" onClick={() => setScope("second-product")}>
					Switch product
				</button>
			</AnchorDataTable>
		);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		await userEvent.type(
			canvas.getByPlaceholderText("Search keys"),
			"checkout",
		);
		await expect(canvas.getByText("0 selected on this page")).toBeVisible();
		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		await userEvent.click(
			canvas.getByRole("button", { name: "Switch product" }),
		);
		await expect(canvas.getByText("0 selected on this page")).toBeVisible();
	},
};

export const BulkDeleteReturnsFromEmptyLastPage: Story = {
	args: bulkArgs,
	render: (args) => {
		const [pagination, setPagination] = useState({ pageIndex: 1, pageSize: 3 });
		return (
			<AnchorDataTable
				{...args}
				data={pagination.pageIndex === 1 ? [rows[0]] : rows.slice(1)}
				total={4}
				pagination={pagination}
				onPaginationChange={setPagination}
			/>
		);
	},
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole("checkbox", { name: "Select all" }));
		const dialog = await openBulkDelete(canvasElement);
		const alertDialog = screen.getByRole("alertdialog");
		await userEvent.click(
			dialog.getByRole("button", { name: "Delete selected" }),
		);
		await expect(await canvas.findByText("checkout-staging")).toBeVisible();
		await expect(canvas.getByText("0 selected on this page")).toBeVisible();
		await waitFor(() => expect(alertDialog).not.toBeInTheDocument());
	},
};
