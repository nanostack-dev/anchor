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

type Option = { label: string; value: string };

interface FacetedFilterProps {
	label: string;
	options: Option[];
	selected: string[];
	onChange: (selected: string[]) => void;
	placeholder?: string;
	multi?: boolean;
}

/** Above this many options the filter offers a search box. */
const SEARCH_THRESHOLD = 8;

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
}: FacetedFilterProps) {
	const [search, setSearch] = React.useState("");
	const [menuOpen, setMenuOpen] = React.useState(false);

	const labelOf = (value: string) =>
		options.find((opt) => opt.value === value)?.label || value;

	const trigger = (
		<Button variant="outline" size="sm" trailing={<CaretDownIcon />}>
			{selected.length > 0
				? `${label}: ${selected.map(labelOf).join(", ")}`
				: label}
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

	const query = search.trim().toLowerCase();
	const visible = query
		? options.filter(
				(opt) =>
					opt.label.toLowerCase().includes(query) ||
					opt.value.toLowerCase().includes(query),
			)
		: options;

	const toggle = (value: string, checked: boolean) =>
		onChange(
			checked
				? [...selected.filter((v) => v !== value), value]
				: selected.filter((v) => v !== value),
		);

	return (
		<Popover
			trigger={trigger}
			title={placeholder ?? `Filter by ${label.toLowerCase()}`}
			size="sm"
			onOpenChange={(open) => {
				if (!open) setSearch("");
			}}
		>
			<Stack gap={3}>
				{options.length > SEARCH_THRESHOLD && (
					<Input
						size="sm"
						leading={<MagnifyingGlassIcon />}
						aria-label={`Search ${label.toLowerCase()} options`}
						placeholder="Search..."
						value={search}
						onValueChange={setSearch}
					/>
				)}
				{visible.length === 0 ? (
					<Text tone="muted" size="sm">
						No options found.
					</Text>
				) : (
					<ScrollArea label={`${label} options`} maxHeight="sm">
						<Stack gap={2}>
							{visible.map((opt) => (
								<Checkbox
									key={opt.value}
									label={opt.label}
									checked={selected.includes(opt.value)}
									onCheckedChange={(checked) => toggle(opt.value, checked)}
								/>
							))}
						</Stack>
					</ScrollArea>
				)}
			</Stack>
		</Popover>
	);
}
