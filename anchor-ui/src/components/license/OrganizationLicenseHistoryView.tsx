import type { OrganizationLicenseChangeResponse } from "@/client";
import { formatDateTime } from "@/components/common/DateTime";
import {
	Alert,
	Box,
	Button,
	EmptyState,
	Inline,
	Skeleton,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import {
	ArrowRightIcon,
	ClockCounterClockwiseIcon as History,
} from "@phosphor-icons/react";
import { formatLicenseValue, licenseFieldLabel } from "./license-field-label";
import {
	type LicenseFieldMove,
	describeMoment,
	groupHistoryByMoment,
} from "./license-history-format";

export interface OrganizationLicenseHistoryViewProps {
	items: OrganizationLicenseChangeResponse[];
	total: number;
	isLoading?: boolean;
	errorMessage?: string | null;
	onRetry?: () => void;
	onLoadMore?: () => void;
	isLoadingMore?: boolean;
	loadMoreErrorMessage?: string | null;
	/**
	 * Resolves a template identifier to the name an operator knows it by. An
	 * entry naming `ltpl_3I11xG...` says nothing on a page whose job is to
	 * explain what a customer was given.
	 */
	templateName?: (templateId: string) => string | undefined;
	/** Names a field as the rest of the page does. */
	fieldLabel?: (field: string) => string;
}

export function OrganizationLicenseHistoryView({
	items,
	total,
	isLoading = false,
	errorMessage = null,
	onRetry,
	onLoadMore,
	isLoadingMore = false,
	loadMoreErrorMessage = null,
	templateName = () => undefined,
	fieldLabel = licenseFieldLabel,
}: OrganizationLicenseHistoryViewProps) {
	if (isLoading) {
		return (
			<Stack gap={2}>
				<Skeleton shape="rect" height="xl" />
				<Skeleton shape="rect" height="xl" />
				<Skeleton shape="rect" height="xl" />
			</Stack>
		);
	}

	if (errorMessage) {
		return (
			<Alert
				tone="critical"
				title="Couldn’t load license history"
				action={
					onRetry ? (
						<Button size="sm" onClick={onRetry}>
							Try again
						</Button>
					) : undefined
				}
			>
				{errorMessage}
			</Alert>
		);
	}

	if (items.length === 0) {
		return (
			<EmptyState
				icon={<History />}
				size="sm"
				title="No changes yet"
				description="Changes to this organization’s license appear here, newest first."
			/>
		);
	}

	return (
		<Stack gap={3}>
			<Box
				as="ol"
				className="divide-y divide-border-subtle border-border-subtle border-y"
			>
				{groupHistoryByMoment(items).map((entries) => (
					<HistoryMoment
						key={entries[0].id}
						entries={entries}
						templateName={templateName}
						fieldLabel={fieldLabel}
					/>
				))}
			</Box>
			{onLoadMore && (
				<Inline gap={3} justify="between">
					{loadMoreErrorMessage ? (
						<Text size="xs" tone="critical" role="alert">
							{loadMoreErrorMessage}
						</Text>
					) : (
						<Text size="xs" tone="muted">
							Showing {items.length} of {total}
						</Text>
					)}
					<Button size="sm" onClick={onLoadMore} loading={isLoadingMore}>
						Load older changes
					</Button>
				</Inline>
			)}
		</Stack>
	);
}

function HistoryMoment({
	entries,
	templateName,
	fieldLabel,
}: {
	entries: OrganizationLicenseChangeResponse[];
	templateName: (templateId: string) => string | undefined;
	fieldLabel: (field: string) => string;
}) {
	const { changed_at: changedAt } = entries[0];
	const { headline, moves, startingValues } = describeMoment(
		entries,
		templateName,
	);
	const starting = Object.entries(startingValues ?? {}).sort(([a], [b]) =>
		a.localeCompare(b),
	);

	return (
		<Box
			as="li"
			className="grid grid-cols-1 gap-x-8 gap-y-1 py-3 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]"
		>
			<time dateTime={changedAt} className="text-fg-muted tabular-nums">
				{formatDateTime(changedAt)}
			</time>
			<Box className="flex min-w-0 flex-col gap-1.5">
				{headline && (
					<Box className="wrap-anywhere">
						<Text size="sm" weight="medium">
							{headline}
						</Text>
					</Box>
				)}
				{moves.length > 0 && (
					<Box as="ul" className="flex flex-col gap-1.5">
						{moves.map((move) => (
							<FieldMove
								key={move.field}
								move={move}
								label={fieldLabel(move.field)}
							/>
						))}
					</Box>
				)}
				{starting.length > 0 && (
					<details>
						<summary className="w-fit cursor-pointer rounded-xs text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-border-focus focus-visible:outline-offset-2">
							{starting.length} starting{" "}
							{starting.length === 1 ? "value" : "values"}
						</summary>
						<dl className="mt-2 grid grid-cols-1 gap-x-10 gap-y-1.5 md:grid-cols-2">
							{starting.map(([field, value]) => (
								<Box
									key={field}
									className="flex justify-between gap-4 wrap-anywhere"
								>
									<dt className="text-fg-muted">{fieldLabel(field)}</dt>
									<dd className="text-right tabular-nums">
										{formatLicenseValue(field, value)}
									</dd>
								</Box>
							))}
						</dl>
					</details>
				)}
			</Box>
		</Box>
	);
}

function FieldMove({ move, label }: { move: LicenseFieldMove; label: string }) {
	return (
		<li className="flex flex-wrap items-center gap-x-2 wrap-anywhere">
			<span>{label}</span>
			<span className="text-fg-muted tabular-nums">
				{formatLicenseValue(move.field, move.from)}
			</span>
			<ArrowRightIcon
				aria-label="to"
				className="size-3.5 shrink-0 text-fg-muted"
			/>
			<span className="font-medium tabular-nums">
				{formatLicenseValue(move.field, move.to)}
			</span>
			{move.resetTo && (
				<span className="text-fg-muted">follows {move.resetTo}</span>
			)}
		</li>
	);
}
