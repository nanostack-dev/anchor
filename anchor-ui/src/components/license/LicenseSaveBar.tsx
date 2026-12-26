import { FormAlert } from "@/components/common/FormAlert";
import { Box, Button, Inline, Text } from "@nanostackorg/design-system";
import { ArrowRightIcon } from "@phosphor-icons/react";
import type { LicenseFieldState } from "./license-draft";
import { formatLicenseValue } from "./license-field-label";

const shownChanges = 4;

export interface LicenseSaveBarProps {
	changes: LicenseFieldState[];
	tierName: string;
	saving: boolean;
	errorMessage?: string;
	onDiscard: () => void;
}

/** What saving will change, with the form's submit button. */
export function LicenseSaveBar({
	changes,
	tierName,
	saving,
	errorMessage,
	onDiscard,
}: LicenseSaveBarProps) {
	const hidden = changes.length - shownChanges;

	return (
		<Box
			as="section"
			aria-label="Unsaved changes"
			className="sticky bottom-4 z-10 flex translate-y-0 flex-col gap-3 rounded-xl bg-raised p-3 pl-5 opacity-100 shadow-lg ring-1 ring-border-strong transition-[translate,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0"
		>
			<FormAlert title="Couldn’t save" message={errorMessage} />
			<Box className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
				<Box
					as="ul"
					className="flex min-w-0 flex-1 basis-72 flex-wrap items-center gap-x-6 gap-y-1"
				>
					{changes.slice(0, shownChanges).map((change) => (
						<li
							key={change.field.name}
							className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 text-sm"
						>
							<span className="wrap-anywhere text-fg-muted">
								{change.label}
							</span>
							{change.error ? (
								<Text as="span" size="sm" tone="critical">
									needs a valid value
								</Text>
							) : (
								<>
									<span className="max-w-40 truncate text-fg-muted tabular-nums">
										{formatLicenseValue(change.field.name, change.held)}
									</span>
									<ArrowRightIcon
										aria-label="to"
										className="size-3.5 shrink-0 text-fg-muted"
									/>
									<span className="max-w-40 truncate font-medium text-fg tabular-nums">
										{formatLicenseValue(change.field.name, change.value)}
									</span>
									{change.pending === "reset" && (
										<span className="text-fg-muted">follows {tierName}</span>
									)}
								</>
							)}
						</li>
					))}
					{hidden > 0 && (
						<li className="text-fg-muted text-sm">and {hidden} more</li>
					)}
				</Box>
				<Inline gap={2}>
					<Button variant="ghost" onClick={onDiscard} disabled={saving}>
						Discard
					</Button>
					<Button type="submit" variant="solid" tone="accent" loading={saving}>
						Save {changes.length} {changes.length === 1 ? "change" : "changes"}
					</Button>
				</Inline>
			</Box>
		</Box>
	);
}
