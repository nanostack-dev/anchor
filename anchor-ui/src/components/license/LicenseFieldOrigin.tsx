import { Box, Button, Text } from "@nanostackorg/design-system";
import type { LicenseFieldState } from "./license-draft";
import { formatLicenseValue } from "./license-field-label";

export interface LicenseFieldOriginProps {
	state: LicenseFieldState;
	tierName: string;
	disabled?: boolean;
	onReset: () => void;
	onUndo: () => void;
}

const longestNameInButton = 20;

/** Whether a field follows the tier, and the way back to it when it does not. */
export function LicenseFieldOrigin({
	state,
	tierName,
	disabled,
	onReset,
	onUndo,
}: LicenseFieldOriginProps) {
	const { field, label, tier, value, isCustom, willBeCustom, pending } = state;
	const hasTier = tier !== undefined;

	const note =
		pending === "reset"
			? `Will follow ${tierName}`
			: !willBeCustom
				? `Follows ${tierName}`
				: !hasTier
					? `Not set by ${tierName}`
					: value === tier
						? `Same as ${tierName}, set here`
						: `${tierName} gives ${formatLicenseValue(field.name, tier)}`;

	const action =
		pending === "reset" || (pending === "set" && !isCustom)
			? { label: "Undo", name: `Undo ${label}`, run: onUndo }
			: willBeCustom && hasTier
				? {
						label:
							tierName.length > longestNameInButton
								? "Reset to tier"
								: `Reset to ${tierName}`,
						name: `Reset ${label} to ${tierName}`,
						run: onReset,
					}
				: undefined;

	return (
		<Box className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-4">
			<Box className="min-w-0 wrap-anywhere">
				<Text as="span" size="sm" tone="muted" tabular>
					{note}
				</Text>
			</Box>
			{action && (
				<Box className="-ml-2.5">
					<Button
						variant="ghost"
						size="sm"
						aria-label={action.name}
						onClick={action.run}
						disabled={disabled}
					>
						{action.label}
					</Button>
				</Box>
			)}
		</Box>
	);
}
