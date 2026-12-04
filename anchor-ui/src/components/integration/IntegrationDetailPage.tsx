import { Page, type PageCrumb } from "@/components/common/Page";
import {
	Alert,
	Badge,
	type BadgeProps,
	Button,
	Card,
	EmptyState,
	Grid,
	Inline,
	Spinner,
	Stack,
	Stat,
	Text,
} from "@nanostackorg/design-system";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

export interface IntegrationAuditEntry {
	id: string;
	title: string;
	description: string;
	timestamp: string;
	severity?: "info" | "success" | "warning" | "error";
}
interface IntegrationDetailPageProps {
	title: string;
	description: string;
	/** Badges under the description: the product, the provider, the instance. */
	meta?: ReactNode;
	summary: { label: string; value: string | number }[];
	children: ReactNode;
	/** The provider's activity feed. Omit it for a provider that records none. */
	auditEntries?: IntegrationAuditEntry[];
	auditIsLoading?: boolean;
	auditErrorMessage?: string | null;
	auditTitle?: string;
	onLoadMoreAudit?: () => void;
	auditIsLoadingMore?: boolean;
	auditLoadMoreErrorMessage?: string | null;
	auditTotal?: number;
	breadcrumb?: PageCrumb[];
}
const auditTone: Record<
	NonNullable<IntegrationAuditEntry["severity"]>,
	NonNullable<BadgeProps["tone"]>
> = { info: "info", success: "success", warning: "warning", error: "critical" };
const auditLabel: Record<
	NonNullable<IntegrationAuditEntry["severity"]>,
	string
> = { info: "Info", success: "Success", warning: "Warning", error: "Error" };

export function IntegrationDetailPage({
	title,
	description,
	meta,
	summary,
	children,
	auditEntries,
	auditIsLoading = false,
	auditErrorMessage,
	auditTitle = "Audit log",
	onLoadMoreAudit,
	auditIsLoadingMore = false,
	auditLoadMoreErrorMessage = null,
	auditTotal,
	breadcrumb,
}: IntegrationDetailPageProps) {
	const sortedAuditEntries = [...(auditEntries ?? [])].sort(
		(a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
	);
	return (
		<Page
			title={title}
			description={description}
			meta={meta}
			breadcrumb={breadcrumb}
			variant="narrow"
		>
			{summary.length > 0 && (
				<Grid columns={{ min: 200 }}>
					{summary.map((item) => (
						<Card key={item.label}>
							<Stat label={item.label} value={item.value} />
						</Card>
					))}
				</Grid>
			)}
			{children}
			{auditEntries === undefined ? null : (
				<Card
					title={auditTitle}
					headingLevel={2}
					description="Recent integration activity, newest first."
				>
					{auditIsLoading ? (
						<Inline>
							<Spinner label="Loading audit activity" />
							<Text tone="muted">Loading audit activity...</Text>
						</Inline>
					) : auditErrorMessage ? (
						<Alert tone="critical" title="The audit log did not load">
							{auditErrorMessage}
						</Alert>
					) : sortedAuditEntries.length === 0 ? (
						<EmptyState
							size="sm"
							icon={<ClockCounterClockwiseIcon />}
							title="No activity yet"
							description="Webhook deliveries, configuration changes and sync results appear here as they happen."
						/>
					) : (
						<Stack gap={4}>
							<ul className="flex flex-col">
								{sortedAuditEntries.map((entry) => (
									<li
										key={entry.id}
										className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle py-3 [overflow-wrap:anywhere] first:pt-0 last:border-0 last:pb-0"
									>
										<Stack gap={1}>
											<Inline>
												<Badge tone={auditTone[entry.severity ?? "info"]}>
													{auditLabel[entry.severity ?? "info"]}
												</Badge>
												<Text weight="medium">{entry.title}</Text>
											</Inline>
											<Text tone="muted" size="xs">
												{entry.description}
											</Text>
										</Stack>
										<Text tone="muted" size="xs">
											{new Date(entry.timestamp).toLocaleString()}
										</Text>
									</li>
								))}
							</ul>
							{onLoadMoreAudit ? (
								<Inline justify="between" gap={4}>
									{auditLoadMoreErrorMessage ? (
										<Text size="xs" tone="critical" role="alert">
											{auditLoadMoreErrorMessage}
										</Text>
									) : (
										<Text size="xs" tone="muted">
											{auditTotal === undefined
												? `Showing ${sortedAuditEntries.length}`
												: `Showing ${sortedAuditEntries.length} of ${auditTotal}`}
										</Text>
									)}
									<Button
										variant="outline"
										size="sm"
										onClick={onLoadMoreAudit}
										disabled={auditIsLoadingMore}
									>
										{auditIsLoadingMore ? "Loading…" : "Load older activity"}
									</Button>
								</Inline>
							) : null}
						</Stack>
					)}
				</Card>
			)}
		</Page>
	);
}
