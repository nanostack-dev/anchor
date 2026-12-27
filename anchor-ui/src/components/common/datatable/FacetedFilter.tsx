import {
	Button,
	Checkbox,
	Input,
	Menu,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	Popover,
	ScrollArea,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import { CaretDownIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import * as React from "react";
import { type FilterOption, matchesOption } from "./filter-choices";

/** For options that come from a request of their own, made while the filter is open. */
export interface RequestedOptions {
	onOpenChange?: (open: boolean) => void;
	loading?: boolean;
	failure?: { message: string; onRetry: () => void };
	/** Set when the API searches the options: they are the answer to the typed text, so the filter does not search them again. */
	serverSearch?: {
		onChange: (text: string) => void;
		by: string;
		shown: number;
		total: number;
	};
}

interface FacetedFilterProps extends RequestedOptions {
	label: string;
	options: FilterOption[];
	selected: string[];
	onChange: (selected: string[]) => void;
	placeholder?: string;
	multi?: boolean;
}

/** Above this many options the filter offers a search box. */
const SEARCH_THRESHOLD = 8;

/** Requested options can be many thousands: the filter draws this many, and its search box finds the rest. */
const SHOWN_REQUESTED_OPTIONS = 100;

/**
 * One filter of a data table. A single value from a short list opens a `Menu`
 * of radio items; several values open a `Popover` of checkboxes, with a search
 * box once the list is long (Field `tables-and-filters` pattern).
 */
export function FacetedFilter({
	label,
	options,
	selected,
	onChange,
	placeholder,
	multi = true,
	onOpenChange,
	loading = false,
	failure,
	serverSearch,
}: FacetedFilterProps) {
	const [search, setSearch] = React.useState("");
	const changeSearch = (text: string) => {
		setSearch(text);
		serverSearch?.onChange(text);
	};
	const [menuOpen, setMenuOpen] = React.useState(false);

	const labelOf = (value: string) =>
		options.find((opt) => opt.value === value)?.label || value;

	const trigger = (
		<Button variant="outline" size="sm" trailing={<CaretDownIcon />}>
			<span className="block max-w-[min(20rem,60vw)] truncate">
				{selected.length > 0
					? `${label}: ${selected.map(labelOf).join(", ")}`
					: label}
			</span>
		</Button>
	);

	if (!multi) {
		return (
			<Menu open={menuOpen} onOpenChange={setMenuOpen} trigger={trigger}>
				{options.length === 0 ? (
					<MenuItem disabled>No options found.</MenuItem>
				) : (
					<MenuRadioGroup
						label={`${label} filter`}
						value={selected[0] ?? ""}
						onValueChange={(value) => {
							onChange([value]);
							setMenuOpen(false);
						}}
					>
						{options.map((opt) => (
							<MenuRadioItem key={opt.value} value={opt.value}>
								{opt.label}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				)}
			</Menu>
		);
	}

	const noun = label === label.toUpperCase() ? label : label.toLowerCase();
	const isRequested = onOpenChange !== undefined;
	// A person types at once, before requested options say how many there are.
	const hasSearch = isRequested || options.length > SEARCH_THRESHOLD;
	const matching = serverSearch
		? options
		: options.filter((opt) => matchesOption(opt, search));
	const visible =
		isRequested && !serverSearch
			? matching.filter(
					(opt, index) =>
						index < SHOWN_REQUESTED_OPTIONS || selected.includes(opt.value),
				)
			: matching;
	const count = serverSearch ?? {
		shown: visible.length,
		total: matching.length,
	};

	const toggle = (value: string, checked: boolean) =>
		onChange(
			checked
				? [...selected.filter((v) => v !== value), value]
				: selected.filter((v) => v !== value),
		);

	return (
		<Popover
			trigger={trigger}
			title={placeholder ?? `Filter by ${noun}`}
			size="sm"
			onOpenChange={(open) => {
				if (!open) changeSearch("");
				onOpenChange?.(open);
			}}
		>
			<Stack gap={3}>
				{hasSearch && (!failure || search !== "") && (
					<Input
						size="sm"
						leading={<MagnifyingGlassIcon />}
						aria-label={`Search ${noun} options`}
						placeholder={
							serverSearch
								? serverSearch.by.charAt(0).toUpperCase() +
									serverSearch.by.slice(1)
								: "Search..."
						}
						value={search}
						onValueChange={changeSearch}
					/>
				)}
				{failure && (
					<Stack gap={2} align="start">
						<Text tone="critical" size="sm">
							{failure.message}
						</Text>
						<Button size="sm" onClick={failure.onRetry}>
							Try again
						</Button>
					</Stack>
				)}
				{visible.length > 0 && (
					<ScrollArea label={`${label} options`} maxHeight="sm">
						<Stack gap={2}>
							{visible.map((opt) => (
								<Checkbox
									key={opt.value}
									label={opt.label}
									description={opt.description}
									checked={selected.includes(opt.value)}
									onCheckedChange={(checked) => toggle(opt.value, checked)}
								/>
							))}
						</Stack>
					</ScrollArea>
				)}
				{loading && (
					<Text tone="muted" size="sm">
						Loading options…
					</Text>
				)}
				{!loading && !failure && visible.length === 0 && (
					<>
						<Text tone="muted" size="sm">
							No options found.
						</Text>
						{serverSearch && search.trim() !== "" && (
							<Text tone="muted" size="sm">
								{`Search by ${serverSearch.by}.`}
							</Text>
						)}
					</>
				)}
				{!loading && !failure && count.shown < count.total && (
					<Text tone="muted" size="sm">
						{`Showing ${count.shown} of ${count.total}. Search to find the others.`}
					</Text>
				)}
			</Stack>
		</Popover>
	);
}
