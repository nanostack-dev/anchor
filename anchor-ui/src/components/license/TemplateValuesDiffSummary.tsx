import type { LicenseTemplateResponse } from "@/client";
import { Heading, Inline, Stack, Text } from "@nanostackorg/design-system";
import { InfoIcon as Info } from "@phosphor-icons/react";
import type { ReactNode } from "react";

interface TemplateValuesDiffSummaryProps {
	target: LicenseTemplateResponse;
	singleSourceName?: string;
	sourceCount: number;
	children: ReactNode;
}

/**
 * Frames the tier comparison, and says plainly when there is nothing to compare
 * against — a selection spread over several tiers has no single "before", and
 * showing one anyway would be a comfortable lie.
 */
export function TemplateValuesDiffSummary({
	target,
	singleSourceName,
	sourceCount,
	children,
}: TemplateValuesDiffSummaryProps) {
	return (
		<Stack gap={3} as="section">
			<Inline gap={3} justify="between" align="baseline">
				<Heading level={3}>
					{singleSourceName
						? `${singleSourceName} → ${target.name}`
						: `Moving to ${target.name}`}
				</Heading>
				{sourceCount > 1 && (
					<Text as="span" size="xs" tone="muted">
						<Inline as="span" gap={1.5}>
							<Info aria-hidden size={14} />
							{sourceCount} tiers in this selection
						</Inline>
					</Text>
				)}
			</Inline>
			{children}
		</Stack>
	);
}
