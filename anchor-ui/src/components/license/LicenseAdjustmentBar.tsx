import { Box, Button, Inline, Stack, Text } from "@nanostackorg/design-system";

export function LicenseAdjustmentBar({
	fields,
	saving,
	onDiscard,
	onSave,
}: {
	fields: string[];
	saving: boolean;
	onDiscard: () => void;
	onSave: () => void;
}) {
	return (
		<Box className="sticky bottom-4 flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-xl bg-raised p-4 shadow-lg ring-1 ring-border">
			<Stack gap={1}>
				<Text weight="medium">
					{fields.length} field{fields.length === 1 ? "" : "s"} changed
				</Text>
				<Text size="xs" mono tone="muted">
					{fields.join(", ")}
				</Text>
			</Stack>
			<Inline gap={2}>
				<Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
					Discard
				</Button>
				<Button
					variant="solid"
					tone="accent"
					size="sm"
					onClick={onSave}
					loading={saving}
				>
					Adjust this customer
				</Button>
			</Inline>
		</Box>
	);
}
