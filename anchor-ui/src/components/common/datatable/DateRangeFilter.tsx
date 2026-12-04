import {
	Button,
	Field,
	IconButton,
	Inline,
	Input,
	Popover,
	Stack,
} from "@nanostackorg/design-system";
import { CalendarBlankIcon, XIcon } from "@phosphor-icons/react";
import { format } from "date-fns";

interface DateRangeFilterProps {
	label: string;
	value: { from?: string; to?: string };
	onChange: (value: { from?: string; to?: string }) => void;
	placeholder?: string;
}

export function DateRangeFilter({
	label,
	value,
	onChange,
	placeholder = "Pick date range",
}: DateRangeFilterProps) {
	const hasValue = value.from || value.to;
	const displayText = hasValue
		? `${value.from ? format(new Date(value.from), "MMM dd") : "..."} - ${value.to ? format(new Date(value.to), "MMM dd") : "..."}`
		: placeholder;

	return (
		<Inline gap={2} align="center">
			<Popover
				title={`${label} date range`}
				trigger={
					<Button variant="outline" size="sm" leading={<CalendarBlankIcon />}>
						{hasValue ? `${label}: ${displayText}` : label}
					</Button>
				}
			>
				<Stack gap={3}>
					<Field label="From">
						<Input
							type="date"
							value={value.from ?? ""}
							max={value.to}
							onValueChange={(from) =>
								onChange({ from: from || undefined, to: value.to })
							}
						/>
					</Field>
					<Field label="To">
						<Input
							type="date"
							value={value.to ?? ""}
							min={value.from}
							onValueChange={(to) =>
								onChange({ from: value.from, to: to || undefined })
							}
						/>
					</Field>
				</Stack>
			</Popover>
			{hasValue && (
				<IconButton
					variant="ghost"
					size="sm"
					icon={<XIcon />}
					label={`Clear ${label.toLowerCase()}`}
					onClick={() => onChange({ from: undefined, to: undefined })}
				/>
			)}
		</Inline>
	);
}
