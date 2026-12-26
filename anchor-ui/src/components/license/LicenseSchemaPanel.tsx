import { describeQueryError } from "@/lib/http-query-error";
import {
	Alert,
	Box,
	Button,
	Card,
	EmptyState,
	Skeleton,
	Stack,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@nanostackorg/design-system";
import {
	PencilSimpleIcon as PenLine,
	PlusIcon as Plus,
	ScrollIcon as ScrollText,
} from "@phosphor-icons/react";
import { LicenseSchemaFormDialog } from "./LicenseSchemaFormDialog";
import { FIELD_TYPE_LABELS, summarizeRules } from "./license-field-format";
import { useLicenseSchemaQuery } from "./use-license-schema";

interface LicenseSchemaPanelProps {
	productId: string;
}

export function LicenseSchemaPanel({ productId }: LicenseSchemaPanelProps) {
	const {
		data: schema,
		isLoading,
		error,
		failed,
		refetch,
	} = useLicenseSchemaQuery(productId);

	if (isLoading) {
		return (
			<Stack gap={2}>
				<Skeleton shape="rect" height="lg" />
				<Skeleton shape="rect" height="lg" />
				<Skeleton shape="rect" height="lg" />
			</Stack>
		);
	}

	if (failed) {
		const detail = describeQueryError(error);

		return (
			<Alert
				tone="critical"
				title="Couldn’t load the license schema"
				action={
					<Button size="sm" onClick={() => void refetch()}>
						Try again
					</Button>
				}
			>
				{detail}
			</Alert>
		);
	}

	if (!schema) {
		return (
			<EmptyState
				icon={<ScrollText />}
				title="No license schema declared"
				description="A schema declares what a license of this product may contain: its limits, features and tier values."
				actions={
					<LicenseSchemaFormDialog
						productId={productId}
						mode="create"
						trigger={
							<Button variant="solid" tone="accent" leading={<Plus />}>
								Create schema
							</Button>
						}
					/>
				}
			/>
		);
	}

	const hasDescriptions = schema.fields.some((field) => !!field.description);

	return (
		<Card
			padding="none"
			title="Fields"
			headingLevel={2}
			description={schema.description || undefined}
			actions={
				<LicenseSchemaFormDialog
					productId={productId}
					mode="edit"
					existingSchema={schema}
					trigger={
						<Button leading={<PenLine />} variant="outline">
							Edit schema
						</Button>
					}
				/>
			}
		>
			<Table caption="License schema fields">
				<TableHeader>
					<TableRow>
						<TableHead>Name</TableHead>
						<TableHead>Type</TableHead>
						{hasDescriptions && <TableHead>Description</TableHead>}
						<TableHead>Rules</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{schema.fields.map((field) => (
						<TableRow key={field.id}>
							<TableCell mono>{field.name}</TableCell>
							<TableCell>{FIELD_TYPE_LABELS[field.type]}</TableCell>
							{hasDescriptions && (
								<TableCell>
									<Box as="span" className="text-fg-muted">
										{field.description || "—"}
									</Box>
								</TableCell>
							)}
							<TableCell>
								<Box className="min-w-40 whitespace-normal text-fg-muted">
									{summarizeRules(field.type, field.rules)}
								</Box>
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</Card>
	);
}
