import { cn } from "@/lib/utils";
import { Box } from "@nanostackorg/design-system";
import { type CSSProperties, type KeyboardEvent, useState } from "react";
import { formatLicenseNumber } from "./license-field-label";
import {
	type HeadroomLevel,
	fitTrackScale,
	snapToTrack,
	trackPeak,
	trackScaleFits,
	trackStep,
} from "./license-headroom";
import { useTweenedNumber } from "./use-tweened-number";

const usedTone: Record<HeadroomLevel, string> = {
	unreported: "bg-fg-muted",
	room: "bg-fg-muted",
	near: "bg-warning-solid",
	full: "bg-warning-solid",
	over: "bg-critical-solid",
};

const thumbClass = [
	"[&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-md [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-surface [&::-webkit-slider-thumb]:bg-(--thumb) [&::-webkit-slider-thumb]:shadow-md",
	"[&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:duration-150 [&:active::-webkit-slider-thumb]:scale-110 motion-reduce:[&::-webkit-slider-thumb]:transition-none",
	"[&:focus-visible::-webkit-slider-thumb]:outline-2 [&:focus-visible::-webkit-slider-thumb]:outline-offset-2 [&:focus-visible::-webkit-slider-thumb]:outline-border-focus",
	"[&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-md [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-surface [&::-moz-range-thumb]:bg-(--thumb) [&::-moz-range-thumb]:shadow-md",
	"[&:focus-visible::-moz-range-thumb]:outline-2 [&:focus-visible::-moz-range-thumb]:outline-offset-2 [&:focus-visible::-moz-range-thumb]:outline-border-focus",
].join(" ");

const keySteps: Record<string, number> = {
	ArrowRight: 1,
	ArrowUp: 1,
	ArrowLeft: -1,
	ArrowDown: -1,
	PageUp: 10,
	PageDown: -10,
};

export interface LicenseLimitTrackProps {
	label: string;
	limit: number;
	usage?: number;
	level: HeadroomLevel;
	tierName: string;
	tierLimit?: number;
	min?: number;
	max?: number;
	isCustom: boolean;
	disabled?: boolean;
	onChange: (limit: number) => void;
}

/**
 * Usage inside the limit on one line, with the tier's own limit marked. The
 * handle is a native range input, so touch, drag and assistive technology work
 * as they do everywhere else.
 */
export function LicenseLimitTrack({
	label,
	limit,
	usage,
	level,
	tierName,
	tierLimit,
	min = 0,
	max,
	isCustom,
	disabled,
	onChange,
}: LicenseLimitTrackProps) {
	const peak = trackPeak(usage, limit, tierLimit);
	const [fitted, setFitted] = useState(() => fitTrackScale(peak));
	const [dragging, setDragging] = useState(false);
	// A scale that moved under the pointer would run away from it.
	if (!dragging && !trackScaleFits(peak, fitted)) {
		setFitted(fitTrackScale(peak));
	}
	const scale = useTweenedNumber(fitted);
	const share = (value: number) =>
		Math.min(100, Math.max(0, (value / scale) * 100));

	const move = (value: number) =>
		onChange(snapToTrack(value, fitted, { min, max }));

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const steps = keySteps[event.key];
		if (!steps) return;
		event.preventDefault();
		onChange(
			Math.min(
				max ?? Number.POSITIVE_INFINITY,
				Math.max(min, limit + steps * trackStep(fitted)),
			),
		);
	};

	const tierShare = tierLimit === undefined ? undefined : share(tierLimit);

	return (
		<Box className="relative h-15">
			<Box className="absolute inset-x-0 top-3.5 h-3 overflow-hidden rounded-full bg-hover ring-1 ring-border ring-inset">
				<Box
					className="absolute inset-0 origin-left scale-x-(--share) bg-border-strong"
					style={{ "--share": share(limit) / 100 } as CSSProperties}
				/>
				{usage !== undefined && (
					<Box
						className={cn(
							"absolute inset-0 origin-left scale-x-(--share)",
							usedTone[level],
						)}
						style={{ "--share": share(usage) / 100 } as CSSProperties}
					/>
				)}
			</Box>
			{tierLimit !== undefined && tierShare !== undefined && (
				<Box
					className="pointer-events-none absolute top-1 left-(--tier) h-8 border-fg-muted border-l-2 border-dotted"
					style={{ "--tier": `${tierShare}%` } as CSSProperties}
				>
					<span
						className={cn(
							"absolute top-9 block max-w-44 truncate text-fg-muted text-xs tabular-nums",
							tierShare < 15
								? "left-0"
								: tierShare > 85
									? "right-0"
									: "-translate-x-1/2 left-0",
						)}
					>
						{tierName} {formatLicenseNumber(tierLimit)}
					</span>
				</Box>
			)}
			<input
				type="range"
				aria-label={`${label} limit slider`}
				aria-valuetext={formatLicenseNumber(limit)}
				min={0}
				max={scale}
				step="any"
				value={limit}
				disabled={disabled}
				onChange={(event) => move(Number(event.currentTarget.value))}
				onKeyDown={onKeyDown}
				onPointerDown={() => setDragging(true)}
				onPointerUp={() => setDragging(false)}
				onPointerCancel={() => setDragging(false)}
				onLostPointerCapture={() => setDragging(false)}
				onBlur={() => setDragging(false)}
				className={cn(
					"-inset-x-2 absolute top-0 m-0 h-10 w-[calc(100%+1rem)] cursor-ew-resize appearance-none bg-transparent outline-hidden disabled:cursor-not-allowed",
					isCustom
						? "[--thumb:var(--ns-color-accent-solid)]"
						: "[--thumb:var(--ns-color-fg-default)]",
					thumbClass,
				)}
			/>
		</Box>
	);
}
