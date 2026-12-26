import { Box, Button, Heading, Text } from "@nanostackorg/design-system";
import { CaretDownIcon, CaretUpIcon } from "@phosphor-icons/react";
import { type ReactNode, useId } from "react";
import { LicenseFieldControl } from "./LicenseFieldControl";
import { LicenseFieldOrigin } from "./LicenseFieldOrigin";
import { LicenseLimitTrack } from "./LicenseLimitTrack";
import { type LicenseFieldState, licenseNumberBounds } from "./license-draft";
import {
	type HeadroomLevel,
	measureHeadroom,
	needsAttention,
} from "./license-headroom";

const summaryTone: Record<HeadroomLevel, "muted" | "warning" | "critical"> = {
	unreported: "muted",
	room: "muted",
	near: "warning",
	full: "warning",
	over: "critical",
};

export interface LicenseLimitRowProps {
	state: LicenseFieldState;
	usage?: number;
	tierName: string;
	disabled?: boolean;
	onChange: (value: unknown) => void;
	onReset: () => void;
	onUndo: () => void;
	historyOpen: boolean;
	onToggleHistory: () => void;
	/** Drawn under the row while `historyOpen`. */
	history?: (limit: number) => ReactNode;
}

export function LicenseLimitRow({
	state,
	usage,
	tierName,
	disabled,
	onChange,
	onReset,
	onUndo,
	historyOpen,
	onToggleHistory,
	history,
}: LicenseLimitRowProps) {
	const historyId = useId();
	const { field, label, held, tier, value } = state;
	const limit =
		typeof value === "number" && !state.error
			? value
			: typeof held === "number"
				? held
				: 0;
	const { level, summary } = measureHeadroom(usage, limit);

	return (
		<li
			tabIndex={-1}
			data-license-field={field.name}
			className="grid outline-hidden grid-cols-1 items-start gap-x-10 gap-y-2 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_13rem] sm:px-6 lg:grid-cols-[13rem_minmax(0,1fr)_13rem]"
		>
			<Box className="flex min-w-0 flex-col items-start">
				<Box className="wrap-anywhere">
					<Heading level={3} size={4}>
						{label}
					</Heading>
				</Box>
				<Text
					size="sm"
					tone={summaryTone[level]}
					weight={needsAttention(level) ? "medium" : "regular"}
					tabular
				>
					{summary}
				</Text>
				{field.description && (
					<Box className="wrap-anywhere">
						<Text size="sm" tone="muted">
							{field.description}
						</Text>
					</Box>
				)}
				{history && (
					<Box className="-ml-2.5">
						<Button
							variant="ghost"
							size="sm"
							aria-label={`Usage history for ${label}`}
							aria-expanded={historyOpen}
							aria-controls={historyOpen ? historyId : undefined}
							trailing={historyOpen ? <CaretUpIcon /> : <CaretDownIcon />}
							onClick={onToggleHistory}
						>
							Usage history
						</Button>
					</Box>
				)}
			</Box>

			<Box className="min-w-0 sm:order-last sm:col-span-full lg:order-none lg:col-span-1">
				<LicenseLimitTrack
					label={label}
					limit={limit}
					usage={usage}
					level={level}
					tierName={tierName}
					tierLimit={typeof tier === "number" ? tier : undefined}
					{...licenseNumberBounds(field)}
					isCustom={state.willBeCustom}
					disabled={disabled}
					onChange={onChange}
				/>
			</Box>

			<Box className="flex min-w-0 flex-col gap-1">
				<LicenseFieldControl
					state={state}
					name={`${label} limit`}
					disabled={disabled}
					onChange={onChange}
				/>
				<LicenseFieldOrigin
					state={state}
					tierName={tierName}
					disabled={disabled}
					onReset={onReset}
					onUndo={onUndo}
				/>
			</Box>

			{history && historyOpen && (
				<Box
					as="section"
					id={historyId}
					aria-label={`${label} usage history`}
					className="col-span-full min-w-0 border-border-subtle border-t pt-4 sm:order-last"
				>
					{history(limit)}
				</Box>
			)}
		</li>
	);
}
