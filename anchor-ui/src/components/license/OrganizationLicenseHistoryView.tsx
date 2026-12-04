import {
	LicenseChangeType,
	type OrganizationLicenseChangeResponse,
} from "@/client";
import { StatusBadge } from "@/components/common/StatusBadge";
import { cn } from "@/lib/utils";
import {
	Alert,
	Box,
	Button,
	Card,
	EmptyState,
	Inline,
	Skeleton,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import {
	ArrowRightIcon as ArrowRight,
	ClockCounterClockwiseIcon as History,
	SlidersHorizontalIcon as SlidersHorizontal,
} from "@phosphor-icons/react";
import dayjs from "dayjs";
import {
	asValueSet,
	changeTypeLabel,
	formatHistoryValue,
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
	templateName?: (templateId: string) => string;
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
	templateName = (templateId) => templateId,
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
				description="Nothing has been written to this organization’s license. Instantiation and later adjustments appear here, newest first."
			/>
		);
	}

	const moments = groupHistoryByMoment(items);
	const hasMore = Boolean(onLoadMore);

	return (
		<Stack gap={3}>
			<Card padding="none" aria-label="License changes">
				<Box as="ol" className="divide-y divide-border">
					{moments.map((group) => (
						<HistoryMoment
							key={group[0].id}
							entries={group}
							templateName={templateName}
						/>
					))}
				</Box>
			</Card>
			{hasMore && (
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

const fieldGridClass =
	"grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-6 gap-y-1.5 md:grid-cols-[fit-content(18rem)_minmax(0,1fr)]";
const fieldRowClass =
	"col-span-2 grid grid-cols-subgrid items-baseline wrap-anywhere";

function HistoryMoment({
	entries,
	templateName,
}: {
	entries: OrganizationLicenseChangeResponse[];
	templateName: (templateId: string) => string;
}) {
	const first = entries[0];
	const isAdjustment = first.type === LicenseChangeType.ADJUSTED;
	const when = dayjs(first.changed_at).format("D MMMM YYYY H:mm");
	const stampsWholeSet =
		first.type === LicenseChangeType.INSTANTIATED ||
		first.type === LicenseChangeType.SET ||
		first.type === LicenseChangeType.TEMPLATE_SYNCED;

	return (
		<Box
			as="li"
			className={cn(
				"flex flex-col gap-3 px-5 py-4",
				isAdjustment && "bg-hover",
			)}
		>
			<Box className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				{isAdjustment ? (
					<Box
						as="span"
						className="inline-flex items-center gap-2 text-sm font-medium text-fg"
					>
						<SlidersHorizontal aria-hidden className="size-4 shrink-0" />
						{entries.length} {entries.length === 1 ? "field" : "fields"}{" "}
						customized
					</Box>
				) : (
					<StatusBadge tone={stampsWholeSet ? "info" : "neutral"}>
						{changeTypeLabel(first)}
					</StatusBadge>
				)}
				<time
					dateTime={first.changed_at}
					className="text-xs text-fg-muted tabular-nums"
					title={dayjs(first.changed_at).toISOString()}
				>
					{when}
				</time>
			</Box>

			{stampsWholeSet ? (
				<InstantiationBody entry={first} templateName={templateName} />
			) : (
				<Box as="ul" className={fieldGridClass}>
					{entries.map((entry) => (
						<AdjustmentRow key={entry.id} entry={entry} />
					))}
				</Box>
			)}
		</Box>
	);
}

function InstantiationBody({
	entry,
	templateName,
}: {
	entry: OrganizationLicenseChangeResponse;
	templateName: (templateId: string) => string;
}) {
	const values = asValueSet(entry.new_value);
	const names = values
		? Object.keys(values).sort((a, b) => a.localeCompare(b))
		: [];

	return (
		<Stack gap={2}>
			{entry.previous_template_id && (
				<Text>
					<Text as="span" tone="muted">
						Moved from{" "}
					</Text>
					<Text as="span" weight="medium">
						{templateName(entry.previous_template_id)}
					</Text>
				</Text>
			)}
			{entry.template_id && (
				<Text>
					<Text as="span" tone="muted">
						Template{" "}
					</Text>
					<Text as="span" weight="medium">
						{templateName(entry.template_id)}
					</Text>
				</Text>
			)}
			{names.length > 0 && (
				<dl className={fieldGridClass}>
					{names.map((name) => (
						<Box key={name} className={fieldRowClass}>
							<Text as="dt" mono tone="muted">
								{name}
							</Text>
							<Text as="dd" tabular>
								{formatHistoryValue(values?.[name])}
							</Text>
						</Box>
					))}
				</dl>
			)}
		</Stack>
	);
}

function AdjustmentRow({
	entry,
}: {
	entry: OrganizationLicenseChangeResponse;
}) {
	return (
		<Box as="li" className={fieldRowClass}>
			<Text as="span" mono tone="muted">
				{entry.field ?? "—"}
			</Text>
			<Box
				as="span"
				className="inline-flex items-center gap-1.5 text-sm tabular-nums"
			>
				<Text as="span" tone="muted">
					{formatHistoryValue(entry.old_value)}
				</Text>
				<ArrowRight aria-hidden className="size-3.5 shrink-0 text-fg-muted" />
				<Text as="span" weight="medium">
					{formatHistoryValue(entry.new_value)}
				</Text>
			</Box>
		</Box>
	);
}
