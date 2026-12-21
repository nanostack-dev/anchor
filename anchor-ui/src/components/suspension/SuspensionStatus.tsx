import type { Suspension } from "@/client";
import { DateTime } from "@/components/common/DateTime";
import { StatusBadge } from "@/components/common/StatusBadge";
import { DescriptionItem, DescriptionList } from "@nanostackorg/design-system";

interface SuspensionStatusProps {
	status: string;
	suspension?: Suspension | null;
}

export function SuspensionStatus({
	status,
	suspension,
}: SuspensionStatusProps) {
	if (!suspension) {
		return <StatusBadge>{status}</StatusBadge>;
	}
	return (
		<span className="flex min-w-[14rem] max-w-[20rem] flex-col items-start gap-1">
			<StatusBadge>{status}</StatusBadge>
			<span className="block w-full truncate text-sm" title={suspension.reason}>
				{suspension.reason}
			</span>
			<span className="block w-full truncate text-xs text-fg-muted">
				<span title={suspension.actor_email}>{suspension.actor_email}</span>
				{" · "}
				<DateTime value={suspension.suspended_at} />
			</span>
		</span>
	);
}

export function SuspensionRecord({ suspension }: { suspension: Suspension }) {
	return (
		<DescriptionList>
			<DescriptionItem term="Suspended for">
				<span className="whitespace-pre-wrap break-words">
					{suspension.reason}
				</span>
			</DescriptionItem>
			<DescriptionItem term="Suspended by">
				<span className="break-all">{suspension.actor_email}</span>
			</DescriptionItem>
			<DescriptionItem term="Suspended on">
				<DateTime value={suspension.suspended_at} />
			</DescriptionItem>
		</DescriptionList>
	);
}
