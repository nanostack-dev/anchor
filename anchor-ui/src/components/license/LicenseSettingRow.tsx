import { LicenseFieldType } from "@/client";
import { cn } from "@/lib/utils";
import { Box, Text } from "@nanostackorg/design-system";
import { LicenseFieldControl } from "./LicenseFieldControl";
import { LicenseFieldOrigin } from "./LicenseFieldOrigin";
import type { LicenseFieldState } from "./license-draft";

export interface LicenseSettingRowProps {
	state: LicenseFieldState;
	tierName: string;
	disabled?: boolean;
	onChange: (value: unknown) => void;
	onReset: () => void;
	onUndo: () => void;
}

/** A license field that has no usage: a switch, a choice, a number or text. */
export function LicenseSettingRow({
	state,
	tierName,
	disabled,
	onChange,
	onReset,
	onUndo,
}: LicenseSettingRowProps) {
	const { field, label, willBeCustom } = state;
	const isSwitch = field.type === LicenseFieldType.BOOLEAN;
	const isText = field.type === LicenseFieldType.STRING;

	return (
		<li
			tabIndex={-1}
			data-license-field={field.name}
			className={cn(
				"grid min-h-16 outline-hidden items-center gap-x-4 gap-y-2 border-border-subtle border-b py-3",
				isText
					? "grid-cols-1"
					: isSwitch
						? "grid-cols-[minmax(0,1fr)_auto]"
						: "grid-cols-[minmax(0,1fr)_minmax(0,10rem)]",
			)}
		>
			<Box className="min-w-0">
				<Box className="wrap-anywhere">
					<Text weight={willBeCustom ? "semibold" : "regular"}>{label}</Text>
				</Box>
				{field.description && (
					<Box className="wrap-anywhere">
						<Text size="sm" tone="muted">
							{field.description}
						</Text>
					</Box>
				)}
				<LicenseFieldOrigin
					state={state}
					tierName={tierName}
					disabled={disabled}
					onReset={onReset}
					onUndo={onUndo}
				/>
			</Box>
			<LicenseFieldControl
				state={state}
				name={label}
				disabled={disabled}
				onChange={onChange}
			/>
		</li>
	);
}
