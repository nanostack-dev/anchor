import { getLicenseSchema } from "@/client";
import { getLicenseSchemaQueryKey } from "@/client/@tanstack/react-query.gen";
import { getErrorDetail } from "@/lib/api-error";
import { isHttpQueryError, unwrapQuery } from "@/lib/http-query-error";
import {
	Alert,
	Badge,
	Box,
	Button,
	Card,
	EmptyState,
	Inline,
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
import { useQuery } from "@tanstack/react-query";
import { LicenseSchemaFormDialog } from "./LicenseSchemaFormDialog";
import { FIELD_TYPE_LABELS, summarizeRules } from "./license-field-format";

interface LicenseSchemaPanelProps {
	productId: string;
}

export function LicenseSchemaPanel({ productId }: LicenseSchemaPanelProps) {
	const {
		data: schema,
		isLoading,
		error,
		refetch,
	} = useQuery({
		queryKey: getLicenseSchemaQueryKey({ path: { product_id: productId } }),
		// A raw (non-throwing) SDK call rather than getLicenseSchemaOptions():
		// that helper's throwOnError mode discards the HTTP status once the
		// body doesn't parse as an ApiErrorResponse, which is exactly what
		// happens on some deployments' 404s (an empty or plain-text body from
		// an earlier middleware layer, not the handler's own structured
		// error). Matching on status here is reliable either way.
		queryFn: () =>
			unwrapQuery(getLicenseSchema({ path: { product_id: productId } })),
		retry: false,
	});

	if (isLoading) {
		return (
			<Stack gap={2}>
				<Skeleton shape="rect" height="lg" />
				<Skeleton shape="rect" height="lg" />
				<Skeleton shape="rect" height="lg" />
			</Stack>
		);
	}

	// This route documents exactly one 404 case — no schema declared yet —
	// so any 404 here is treated as that, whether or not its body happened to
	// parse into the specific LICENSE_SCHEMA_NOT_FOUND shape.
	const notDeclared = isHttpQueryError(error) && error.status === 404;

	if (error && !notDeclared) {
		const detail = isHttpQueryError(error)
			? (getErrorDetail(error.body) ??
				`The server responded with HTTP ${error.status}.`)
			: (getErrorDetail(error) ??
				"No response was received at all — the request never reached a server, or a browser-level failure (offline, DNS, CORS) stopped it before one could answer.");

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
				description="This product has not declared what a license may contain. Create a schema to start defining limits, features, and tier values."
				actions={
					<LicenseSchemaFormDialog
						productId={productId}
						mode="create"
						trigger={
							<Button variant="solid" tone="accent" leading={<Plus />}>
								Create Schema
							</Button>
						}
					/>
				}
			/>
		);
	}

	return (
		<Stack gap={6}>
			<Inline gap={6} justify="between">
				<Box as="p" className="max-w-2xl text-sm text-fg-muted">
					{schema.description || "No description."}
				</Box>
				<LicenseSchemaFormDialog
					productId={productId}
					mode="edit"
					existingSchema={schema}
					trigger={
						<Button leading={<PenLine />} variant="outline">
							Edit Schema
						</Button>
					}
				/>
			</Inline>

			<Card padding="none">
				<Table caption="License schema fields">
					<TableHeader>
						<TableRow>
							<TableHead>Name</TableHead>
							<TableHead>Type</TableHead>
							<TableHead>Description</TableHead>
							<TableHead>Rules</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{schema.fields.map((field) => (
							<TableRow key={field.id}>
								<TableCell mono>{field.name}</TableCell>
								<TableCell>
									<Badge variant="outline">
										{FIELD_TYPE_LABELS[field.type]}
									</Badge>
								</TableCell>
								<TableCell>
									<Box as="span" className="text-fg-muted">
										{field.description || "—"}
									</Box>
								</TableCell>
								<TableCell>
									<Box className="min-w-48 whitespace-normal text-fg-muted">
										{summarizeRules(field.type, field.rules)}
									</Box>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</Card>
		</Stack>
	);
}
