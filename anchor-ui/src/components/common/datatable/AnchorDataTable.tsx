import {
	ArrowsDownUpIcon,
	CaretDownIcon,
	CaretUpIcon,
	MagnifyingGlassIcon,
	MagnifyingGlassMinusIcon,
	TrayIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import {
	type ColumnDef,
	type PaginationState,
	type RowData,
	type RowSelectionState,
	type SortingState,
	type VisibilityState,
	flexRender,
	getCoreRowModel,
	getFilteredRowModel,
	getPaginationRowModel,
	getSortedRowModel,
	useReactTable,
} from "@tanstack/react-table";

import { getApiErrorMessage } from "@/lib/api-error";
import {
	Alert,
	Button,
	Card,
	Checkbox,
	EmptyState,
	IconButton,
	Input,
	Menu,
	MenuCheckboxItem,
	MenuGroup,
	MenuItem,
	Pagination,
	Select,
	Skeleton,
	Table,
	TableBody,
	TableCell,
	type TableColumnWidth,
	TableHead,
	TableHeader,
	TableRow,
} from "@nanostackorg/design-system";

declare module "@tanstack/react-table" {
	interface ColumnMeta<TData extends RowData, TValue> {
		/** The column's width when the table uses `layout="fixed"`. */
		width?: TableColumnWidth;
		/**
		 * Show the cell on one line, ending with an ellipsis, in the `auto`
		 * layout. The text keeps its wrapping sizes, so the column still gets its
		 * share of the table width (never less than 10rem) and cannot spill into
		 * the next column. Give the cell a `title` with the full value.
		 */
		truncate?: boolean;
	}
}

import {
	type MouseEvent,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { BulkActions, type DataTableBulkAction } from "./BulkActions";
import { FacetedFilter } from "./FacetedFilter";

/**
 * How the current selection came to be.
 *
 * "custom" is what individual row checkboxes produce. It exists so the effect
 * below can tell "the user picked these rows" apart from "the selection was
 * cleared" — collapsing both onto "none" is what made a row toggle wipe itself.
 */
type SelectAllMode = "none" | "page" | "all-matching" | "custom";

type FilterDef =
	| {
			key: string;
			label: string;
			type: "text";
			value: string;
			placeholder?: string;
			options?: undefined;
	  }
	| {
			key: string;
			label: string;
			type: "select";
			value: string[];
			options: { label: string; value: string }[];
			placeholder?: string;
			multi?: boolean;
	  };

// biome-ignore lint/suspicious/noExplicitAny: TanStack ColumnDef is invariant in TValue; the shared table must accept mixed accessor value types.
type DataTableColumnDef<TData> = ColumnDef<TData, any>;

interface AnchorDataTableProps<
	TData,
	TFilters = Record<string, string | string[]>,
> {
	columns: DataTableColumnDef<TData>[];
	data: TData[];
	loading?: boolean;
	total: number;
	pagination: PaginationState;
	onPaginationChange: (
		updater: PaginationState | ((old: PaginationState) => PaginationState),
	) => void;
	sorting: SortingState;
	onSortingChange: (
		updater: SortingState | ((old: SortingState) => SortingState),
	) => void;
	fullTextSearch?: string;
	onFullTextSearchChange?: (search: string) => void;
	fullTextSearchPlaceHolder?: string;
	filters?: FilterDef[];
	onFiltersChange?: (filters: TFilters) => void;
	children?: ReactNode;
	pageSizeOptions?: number[];
	bulkActions?: DataTableBulkAction<TData>[];
	getRowId?: (row: TData) => string;
	getRowLabel?: (row: TData) => string;
	selectionScope?: string;
	onBulkActionComplete?: () => Promise<unknown>;
	onSelectionChange?: (selected: TData[] | "all-matching" | []) => void;
	enableRowSelection?: boolean;
	onRowClick?: (row: TData) => void;
	isRowClickable?: (row: TData) => boolean;
	/**
	 * Plural noun for the rows, e.g. `"organizations"`. Used verbatim in the
	 * empty and error copy so every table names what it could not show.
	 */
	resourceName?: string;
	/**
	 * The first-use empty state: what the rows are for and the action that
	 * creates the first one. Defaults to "Once <rows> exist, they will appear here."
	 */
	empty?: { description?: string; action?: ReactNode };
	/** Load failure for `data`. The table renders it in place of the rows. */
	error?: unknown;
	/** Wire to the query's `refetch` so the error state can offer a retry. */
	onRetry?: () => void;
	/** Names the table for screen readers. Defaults to the resource name. */
	caption?: string;
	/**
	 * `fixed` sizes columns from each column's `meta.width` (the one column
	 * without a width takes the rest), so the table never outgrows its frame.
	 */
	layout?: "auto" | "fixed";
}

/**
 * API messages arrive with inconsistent punctuation, and these are stitched
 * into sentences alongside our own copy. Terminate them so the seam reads.
 */
function errorMessage(error: unknown): string | undefined {
	const raw =
		getApiErrorMessage(error) ??
		(error instanceof Error ? error.message : undefined);
	if (!raw) return undefined;
	return /[.!?]$/.test(raw) ? raw : `${raw}.`;
}

const UTILITY_COLUMNS = new Set(["select", "actions"]);

export function AnchorDataTable<
	TData,
	TFilters = Record<string, string | string[]>,
>({
	columns,
	data,
	loading = false,
	total,
	pagination,
	onPaginationChange,
	sorting,
	onSortingChange,
	fullTextSearch,
	onFullTextSearchChange,
	fullTextSearchPlaceHolder = "Search...",
	filters,
	onFiltersChange,
	children,
	pageSizeOptions = [10, 20, 50, 100],
	bulkActions,
	getRowId,
	getRowLabel,
	selectionScope,
	onBulkActionComplete,
	onSelectionChange,
	enableRowSelection = true,
	onRowClick,
	isRowClickable,
	resourceName,
	empty,
	error,
	onRetry,
	caption,
	layout = "auto",
}: AnchorDataTableProps<TData, TFilters>) {
	const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
	const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
	const [selectAllMode, setSelectAllMode] = useState<SelectAllMode>("none");
	const [bulkRunning, setBulkRunning] = useState(false);
	const bulkActionsEnabled = !!bulkActions?.length;
	const queryScope = JSON.stringify([
		selectionScope,
		fullTextSearch,
		filters?.map((filter) => [filter.key, filter.value]),
	]);
	const bulkSelectionScope = JSON.stringify([queryScope, pagination, sorting]);
	const previousScopes = useRef({ queryScope, bulkSelectionScope });
	useEffect(() => {
		const previous = previousScopes.current;
		if (previous.bulkSelectionScope === bulkSelectionScope) return;
		previousScopes.current = { queryScope, bulkSelectionScope };
		// "All matching" names the query, so it holds on every page and in every
		// order, but not for another query. Picked rows never carry over: a tick
		// must not reach a row the user has not seen.
		if (selectAllMode === "all-matching" && previous.queryScope === queryScope)
			return;
		setRowSelection({});
		setSelectAllMode("none");
	}, [queryScope, bulkSelectionScope, selectAllMode]);

	const buildFilterValues = () =>
		Object.fromEntries(
			(filters ?? []).map((filter) => [filter.key, filter.value]),
		);

	// Bulk modes own `rowSelection` outright: each one rewrites it from the mode.
	// "custom" is deliberately absent — under it the row checkboxes are the only
	// writer, so this effect must not touch the selection at all.
	// biome-ignore lint/correctness/useExhaustiveDependencies: page selection must resync when visible rows change across pagination and filtering.
	useEffect(() => {
		if (!enableRowSelection || bulkActionsEnabled) return;
		if (selectAllMode === "none") {
			setRowSelection({});
			onSelectionChange?.([]);
			return;
		}
		if (selectAllMode === "page") {
			const pageRows = table.getRowModel().rows;
			const selection: RowSelectionState = {};
			for (const row of pageRows) {
				selection[row.id] = true;
			}
			setRowSelection(selection);
			onSelectionChange?.(pageRows.map((row) => row.original));
			return;
		}
		if (selectAllMode === "all-matching") {
			setRowSelection({});
			onSelectionChange?.("all-matching");
		}
	}, [
		selectAllMode,
		bulkActionsEnabled,
		enableRowSelection,
		onSelectionChange,
		data,
		pagination.pageIndex,
		pagination.pageSize,
	]);

	// Reporting half of "custom": read the selection the row checkboxes wrote and
	// hand it out. Kept separate from the effect above so that `rowSelection` can
	// be a dependency here without the bulk modes re-triggering on the very state
	// they just wrote.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the report must resend when the picked rows change identity across pagination and filtering.
	useEffect(() => {
		if (!enableRowSelection) return;
		if (selectAllMode !== "custom") return;
		onSelectionChange?.(
			table.getSelectedRowModel().rows.map((row) => row.original),
		);
	}, [
		selectAllMode,
		enableRowSelection,
		onSelectionChange,
		rowSelection,
		data,
	]);

	const hasActiveFilters = (filters ?? []).some(
		(filter) => filter.value.length > 0,
	);
	const hasActiveSearch = (fullTextSearch ?? "").length > 0;
	// A narrowed view: the user asked for a subset, so "nothing here" means
	// "nothing matched", not "you have none".
	const isNarrowed = hasActiveFilters || hasActiveSearch;
	// Name what the user actually applied, so the recovery button names its action.
	const narrowedBy =
		hasActiveFilters && hasActiveSearch
			? "search and filters"
			: hasActiveFilters
				? "filters"
				: "search";

	const clearAllFilters = () => {
		if (!filters || !onFiltersChange) return;
		onFiltersChange(
			Object.fromEntries(
				filters.map((f) => [f.key, f.type === "text" ? "" : []]),
			) as TFilters,
		);
	};

	// Recovery action offered by the "no matches" state: drop every constraint
	// the user has applied, search included, and go back to page one.
	const resetQuery = () => {
		clearAllFilters();
		onFullTextSearchChange?.("");
		onPaginationChange({ ...pagination, pageIndex: 0 });
	};

	const renderFilters = () => {
		if (!filters || !onFiltersChange) return null;

		return (
			<>
				{filters.map((filter) =>
					filter.type === "text" ? (
						<div key={filter.key} className="min-w-0 max-w-xs flex-[1_1_10rem]">
							<Input
								aria-label={filter.placeholder || filter.label}
								placeholder={filter.placeholder || filter.label}
								value={filter.value}
								onValueChange={(value) => {
									onPaginationChange({ ...pagination, pageIndex: 0 });
									onFiltersChange({
										...buildFilterValues(),
										[filter.key]: value,
									} as TFilters);
								}}
							/>
						</div>
					) : filter.type === "select" ? (
						<FacetedFilter
							key={filter.key}
							label={filter.label}
							options={filter.options}
							selected={filter.value}
							multi={filter.multi !== false}
							placeholder={filter.placeholder}
							onChange={(selected) => {
								onPaginationChange({ ...pagination, pageIndex: 0 });
								onFiltersChange({
									...buildFilterValues(),
									[filter.key]: selected,
								} as TFilters);
							}}
						/>
					) : null,
				)}
				{hasActiveFilters && (
					<Button variant="ghost" size="sm" onClick={clearAllFilters}>
						Clear all
					</Button>
				)}
			</>
		);
	};

	// The select column is read through a ref rather than closing over
	// `selectAllMode` directly. A column definition that changes identity makes
	// `flexRender` hand React a brand new component type for every header and
	// cell, so the entire table body unmounts and remounts — on each selection
	// toggle, each keystroke, each page change. Reading the mode from a ref keeps
	// the definition referentially stable while the header still renders the
	// current value: React re-renders the header whenever this component
	// re-renders, which is exactly when the mode changes.
	const bulkActionsEnabledRef = useRef(bulkActionsEnabled);
	bulkActionsEnabledRef.current = bulkActionsEnabled;
	const selectAllModeRef = useRef(selectAllMode);
	selectAllModeRef.current = selectAllMode;

	const selectColumn = useMemo<DataTableColumnDef<TData>>(
		() => ({
			id: "select",
			// Selection and its options menu need independent triggers.
			header: ({ table }) => (
				<div className="flex items-center gap-1">
					<Checkbox
						label="Select all"
						labelHidden
						checked={
							selectAllModeRef.current === "all-matching" ||
							table.getIsAllPageRowsSelected()
						}
						indeterminate={
							selectAllModeRef.current !== "all-matching" &&
							!table.getIsAllPageRowsSelected() &&
							table.getIsSomePageRowsSelected()
						}
						disabled={
							!table.options.enableRowSelection ||
							table.getRowModel().rows.length === 0
						}
						onCheckedChange={(checked) => {
							if (bulkActionsEnabledRef.current) {
								table.toggleAllPageRowsSelected(checked);
								setSelectAllMode("custom");
							} else {
								setSelectAllMode(checked ? "page" : "none");
							}
						}}
					/>
					<Menu
						trigger={
							<IconButton
								variant="ghost"
								size="sm"
								icon={<CaretDownIcon />}
								label="Selection options"
							/>
						}
					>
						<MenuGroup label="Select">
							<MenuItem
								onClick={() => {
									table.resetRowSelection();
									setSelectAllMode("none");
								}}
							>
								None
							</MenuItem>
							<MenuItem
								onClick={() => {
									if (bulkActionsEnabledRef.current) {
										table.toggleAllPageRowsSelected(true);
										setSelectAllMode("custom");
									} else {
										setSelectAllMode("page");
									}
								}}
							>
								All in current page
							</MenuItem>
							{!bulkActionsEnabledRef.current && (
								<MenuItem onClick={() => setSelectAllMode("all-matching")}>
									All matching query
								</MenuItem>
							)}
						</MenuGroup>
					</Menu>
				</div>
			),
			cell: ({ row }) => (
				<Checkbox
					label="Select row"
					labelHidden
					checked={row.getIsSelected()}
					disabled={!row.getCanSelect()}
					onCheckedChange={(value) => {
						row.toggleSelected(!!value);
						setSelectAllMode("custom");
					}}
				/>
			),
			enableSorting: false,
			enableHiding: false,
		}),
		[],
	);

	// Memoized for the same reason the definition above is: a fresh array here
	// rebuilds every column on every render, which is what remounts the table.
	const tableColumns = useMemo(
		() => (enableRowSelection ? [selectColumn, ...columns] : columns),
		[enableRowSelection, selectColumn, columns],
	);

	const table = useReactTable({
		data,
		getRowId,
		enableRowSelection: enableRowSelection && !loading && !bulkRunning,
		columns: tableColumns,
		pageCount: Math.ceil(total / pagination.pageSize),
		state: {
			pagination,
			sorting,
			globalFilter: fullTextSearch,
			columnVisibility,
			rowSelection,
		},
		manualPagination: true,
		manualSorting: true,
		manualFiltering: true,
		onPaginationChange,
		onSortingChange,
		onGlobalFilterChange: onFullTextSearchChange,
		onColumnVisibilityChange: setColumnVisibility,
		onRowSelectionChange: setRowSelection,
		getCoreRowModel: getCoreRowModel(),
		getPaginationRowModel: getPaginationRowModel(),
		getSortedRowModel: getSortedRowModel(),
		getFilteredRowModel: getFilteredRowModel(),
		debugTable: false,
	});

	const rows = table.getRowModel().rows;
	const noun = resourceName ?? "results";
	const detail = errorMessage(error);
	// A failed refetch behind `keepPreviousData` still has usable rows on screen.
	// Blanking them out would destroy more than it explains, so the full-body
	// error state is reserved for the case where there is nothing left to read.
	const showErrorState = !loading && !!error && rows.length === 0;
	const showStaleWarning = !loading && !!error && rows.length > 0;

	const isRowActionable = (row: TData) =>
		!!onRowClick && !bulkRunning && (isRowClickable?.(row) ?? true);

	const handleRowClick = (event: MouseEvent<HTMLFieldSetElement>) => {
		if (!onRowClick || !(event.target instanceof Element)) return;
		if (
			event.target.closest(
				"a, button, input, select, textarea, label, [role='button'], [role='checkbox'], [role='menuitem'], [contenteditable='true']",
			)
		)
			return;
		const id = event.target
			.closest("tr[data-row-id]")
			?.getAttribute("data-row-id");
		const row = rows.find((candidate) => candidate.id === id);
		if (row && isRowActionable(row.original)) onRowClick(row.original);
	};

	const retryButton = onRetry ? (
		<Button size="sm" onClick={onRetry}>
			Try again
		</Button>
	) : null;
	const pageCount = Math.max(1, Math.ceil(total / pagination.pageSize));

	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the row opens through its own link or button for keyboard users.
		<fieldset
			disabled={bulkRunning}
			className="m-0 min-w-0 border-0 p-0 [&_tr[data-clickable]]:cursor-pointer"
			onClick={handleRowClick}
		>
			<Card padding="none">
				<div className="flex flex-col gap-3 p-4">
					<div className="flex flex-wrap items-center gap-2">
						{onFullTextSearchChange && (
							<div className="min-w-0 max-w-sm flex-[1_1_12rem]">
								<Input
									leading={<MagnifyingGlassIcon />}
									aria-label={fullTextSearchPlaceHolder}
									placeholder={fullTextSearchPlaceHolder}
									value={fullTextSearch ?? ""}
									onValueChange={(value) => {
										onPaginationChange({ ...pagination, pageIndex: 0 });
										onFullTextSearchChange(value);
									}}
								/>
							</div>
						)}
						{children}
						{renderFilters()}
						<div className="ml-auto">
							<Menu
								align="end"
								trigger={
									<Button
										variant="outline"
										size="sm"
										trailing={<CaretDownIcon />}
									>
										Columns
									</Button>
								}
							>
								<MenuGroup label="Toggle columns">
									{table
										.getAllLeafColumns()
										.filter((column) => column.getCanHide())
										.map((column) => (
											<MenuCheckboxItem
												key={column.id}
												checked={column.getIsVisible()}
												onCheckedChange={(value) =>
													column.toggleVisibility(!!value)
												}
											>
												{typeof column.columnDef.header === "string"
													? column.columnDef.header
													: column.id}
											</MenuCheckboxItem>
										))}
								</MenuGroup>
							</Menu>
						</div>
					</div>
					{bulkActionsEnabled && bulkActions && getRowId && (
						<BulkActions
							actions={bulkActions}
							selectedRows={table
								.getSelectedRowModel()
								.rows.map((row) => row.original)}
							getRowId={getRowId}
							getRowLabel={getRowLabel ?? getRowId}
							selectionScope={bulkSelectionScope}
							disabled={loading || bulkRunning || !!error}
							onRunningChange={setBulkRunning}
							onComplete={async (succeeded, failed, action) => {
								setSelectAllMode("custom");
								setRowSelection(
									Object.fromEntries(
										failed.map((row) => [getRowId(row), true]),
									),
								);
								await onBulkActionComplete?.();
								if (
									action.removesRows &&
									failed.length === 0 &&
									succeeded.length === data.length &&
									total - succeeded.length <=
										pagination.pageIndex * pagination.pageSize &&
									pagination.pageIndex > 0
								) {
									onPaginationChange({
										...pagination,
										pageIndex: pagination.pageIndex - 1,
									});
								}
							}}
						/>
					)}
					{showStaleWarning && (
						<Alert
							tone="warning"
							title={`Couldn’t refresh ${noun}${detail ? `: ${detail}` : "."}`}
							action={retryButton}
						>
							Showing the last results loaded.
						</Alert>
					)}
				</div>
				<Table
					caption={caption ?? resourceName ?? "Data table"}
					layout={layout}
				>
					<TableHeader>
						{table.getHeaderGroups().map((headerGroup) => (
							<TableRow key={headerGroup.id}>
								{headerGroup.headers.map((header) => (
									<TableHead
										key={header.id}
										width={header.column.columnDef.meta?.width}
										sort={
											header.column.getIsSorted() === "asc"
												? "ascending"
												: header.column.getIsSorted() === "desc"
													? "descending"
													: header.column.getCanSort()
														? "none"
														: undefined
										}
									>
										{header.isPlaceholder ? null : header.column.getCanSort() ? (
											<div className="-ms-2.5">
												<Button
													type="button"
													variant="ghost"
													size="sm"
													onClick={header.column.getToggleSortingHandler()}
													trailing={
														header.column.getIsSorted() === "desc" ? (
															<CaretDownIcon weight="bold" />
														) : header.column.getIsSorted() === "asc" ? (
															<CaretUpIcon weight="bold" />
														) : (
															<ArrowsDownUpIcon />
														)
													}
												>
													{flexRender(
														header.column.columnDef.header,
														header.getContext(),
													)}
												</Button>
											</div>
										) : (
											flexRender(
												header.column.columnDef.header,
												header.getContext(),
											)
										)}
									</TableHead>
								))}
							</TableRow>
						))}
					</TableHeader>
					<TableBody>
						{loading
							? Array.from({ length: 5 }).map((_, rowIndex) => (
									<TableRow
										// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton placeholder rows have no stable id.
										key={`skeleton-row-${rowIndex}`}
									>
										{table.getVisibleLeafColumns().map((column) => (
											<TableCell key={`skeleton-cell-${rowIndex}-${column.id}`}>
												<Skeleton width="3/4" />
											</TableCell>
										))}
									</TableRow>
								))
							: rows.map((row) => (
									<TableRow
										key={row.id}
										selected={row.getIsSelected()}
										data-row-id={row.id}
										data-clickable={isRowActionable(row.original) || undefined}
									>
										{row.getVisibleCells().map((cell) => (
											<TableCell key={cell.id}>
												{layout === "auto" &&
												!UTILITY_COLUMNS.has(cell.column.id) ? (
													<div
														className={
															cell.column.columnDef.meta?.truncate
																? "line-clamp-1 min-w-40"
																: "min-w-40 md:min-w-0"
														}
													>
														{flexRender(
															cell.column.columnDef.cell,
															cell.getContext(),
														)}
													</div>
												) : (
													flexRender(
														cell.column.columnDef.cell,
														cell.getContext(),
													)
												)}
											</TableCell>
										))}
									</TableRow>
								))}
					</TableBody>
				</Table>
				{showErrorState && (
					<EmptyState
						size="sm"
						icon={<WarningCircleIcon />}
						title={`Couldn’t load ${noun}`}
						description={
							detail ??
							"The request did not complete. Check your connection and try again."
						}
						actions={retryButton}
					/>
				)}
				{!loading && !showErrorState && rows.length === 0 && (
					<EmptyState
						size="sm"
						icon={isNarrowed ? <MagnifyingGlassMinusIcon /> : <TrayIcon />}
						title={
							isNarrowed
								? `No ${noun} match your ${narrowedBy}`
								: `No ${noun} yet`
						}
						description={
							isNarrowed
								? `Try something broader, or clear the ${narrowedBy} you have applied.`
								: (empty?.description ??
									`Once ${noun} exist, they will appear here.`)
						}
						actions={
							isNarrowed ? (
								<Button size="sm" onClick={resetQuery}>
									Clear {narrowedBy}
								</Button>
							) : (
								empty?.action
							)
						}
					/>
				)}
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border-subtle p-4">
					<div className="flex min-w-0 basis-full flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-fg-muted sm:flex-1 sm:basis-auto">
						<span className="whitespace-nowrap tabular-nums">
							{showErrorState || loading ? "" : `${total} total`}
						</span>
						{enableRowSelection && !bulkActionsEnabled && (
							<span className="tabular-nums">
								{table.getSelectedRowModel().rows.length} selected on this page
							</span>
						)}
					</div>
					<Pagination
						page={pagination.pageIndex + 1}
						pageCount={showErrorState ? 1 : pageCount}
						onPageChange={(page) => {
							if (!loading) table.setPageIndex(page - 1);
						}}
						pageSizeSlot={
							<Select
								aria-label="Rows per page"
								size="sm"
								width="auto"
								items={pageSizeOptions.map((size) => ({
									value: String(size),
									label: `Show ${size}`,
								}))}
								value={String(pagination.pageSize)}
								onValueChange={(value) =>
									onPaginationChange({
										...pagination,
										pageSize: Number(value),
										pageIndex: 0,
									})
								}
							/>
						}
					/>
				</div>
			</Card>
		</fieldset>
	);
}
