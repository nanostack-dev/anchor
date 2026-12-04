import {
	Button,
	Inline,
	Menu,
	MenuCheckboxItem,
	MenuGroup,
	MenuItem,
} from "@nanostackorg/design-system";
import { CaretDownIcon } from "@phosphor-icons/react";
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

export function FacetedFilter({
	label,
	options,
	selected,
	onChange,
	multi = true,
}: FacetedFilterProps) {
	const [open, setOpen] = React.useState(false);

	const handleSelect = (value: string) => {
		if (multi) {
			onChange(
				selected.includes(value)
					? selected.filter((v) => v !== value)
					: [...selected, value],
			);
		} else {
			onChange([value]);
			setOpen(false);
		}
	};

	const labelOf = (value: string) =>
		options.find((opt) => opt.value === value)?.label || value;

	return (
		<Inline gap={2} align="center" wrap>
			<Menu
				open={open}
				onOpenChange={setOpen}
				trigger={
					<Button variant="outline" size="sm" trailing={<CaretDownIcon />}>
						{selected.length > 0
							? `${label}: ${selected.map(labelOf).join(", ")}`
							: label}
					</Button>
				}
			>
				<MenuGroup label={`${label} filter`}>
					{options.length === 0 ? (
						<MenuItem disabled>No options found.</MenuItem>
					) : (
						options.map((opt) => (
							<MenuCheckboxItem
								key={opt.value}
								checked={selected.includes(opt.value)}
								onCheckedChange={() => handleSelect(opt.value)}
							>
								{opt.label}
							</MenuCheckboxItem>
						))
					)}
				</MenuGroup>
			</Menu>
		</Inline>
	);
}
