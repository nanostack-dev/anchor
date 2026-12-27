import {
	type EmailTemplateDraftUpdateRequest,
	type EmailTemplateResponse,
	type EmailTemplateVersionResponse,
	type EmailVariableSchema,
	type EmailVariableSchemaItems,
	type EmailVariableSchemaProperty,
	EmailVariableType,
	IntegrationProviderType,
	type TemplateExample,
	type TemplateExampleListResponse,
	getEmailTemplate,
	getEmailTemplateDraft,
	publishEmailTemplate,
} from "@/client";
import {
	getEmailTemplateDraftOptions,
	getEmailTemplateDraftQueryKey,
	getEmailTemplateExamplesOptions,
	getEmailTemplateExamplesQueryKey,
	getEmailTemplateOptions,
	getEmailTemplateQueryKey,
	listIntegrationInstancesOptions,
	previewEmailTemplateMutation,
	saveEmailTemplateExamplesMutation,
	sendEmailMutation,
	updateEmailTemplateDraftMutation,
	updateEmailTemplateMutation,
} from "@/client/@tanstack/react-query.gen";
import { LoadError } from "@/components/common/LoadError";
import { Page } from "@/components/common/Page";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useMediaQuery } from "@/hooks/use-media-query";
import { getApiErrorMessage } from "@/lib/api-error";
import { isMissingRecord, unwrapQuery } from "@/lib/http-query-error";
import { storeSaved } from "@/lib/store-saved";
import {
	Alert,
	Box,
	Button,
	Card,
	Checkbox,
	Code,
	ConfirmDialog,
	CopyButton,
	Dialog,
	DialogClose,
	EmptyState,
	Field,
	IconButton,
	Inline,
	Input,
	Select,
	Skeleton,
	Stack,
	Tab,
	TabList,
	TabPanel,
	Tabs,
	Text,
	Textarea,
	Tooltip,
	useToast,
} from "@nanostackorg/design-system";
import {
	CheckIcon,
	CodeIcon,
	FileTextIcon,
	FloppyDiskIcon,
	PlusIcon,
	TrashIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import {
	type Mutation,
	hashKey,
	useIsMutating,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import Editor from "./LocalEditor";
import { invalidateEmailTemplates } from "./invalidateEmailTemplates";

import { useEffect, useMemo, useRef, useState } from "react";

const NO_ANSWER = "Check your connection and try again.";

const VARIABLE_TYPES: EmailVariableType[] = [
	EmailVariableType.STRING,
	EmailVariableType.NUMBER,
	EmailVariableType.BOOL,
	EmailVariableType.LIST,
	EmailVariableType.OBJECT,
];

type DetectedSchema = {
	name: string;
	type: EmailVariableType;
	items?: EmailVariableSchemaItems;
};

function syncEditorKeys(keys: string[], targetLength: number): string[] {
	const nextKeys = keys.slice(0, targetLength);

	while (nextKeys.length < targetLength) {
		nextKeys.push(crypto.randomUUID());
	}

	return nextKeys;
}

function stringifyExampleValues(
	vars: Record<string, unknown>,
): Record<string, string> {
	const out: Record<string, string> = {};

	for (const [k, v] of Object.entries(vars)) {
		if (v !== null && v !== undefined) {
			out[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
		}
	}

	return out;
}

// Extracts all .ident references from a template fragment.
function extractRefs(src: string): string[] {
	const seen = new Set<string>();
	for (const action of src.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
		const expression = action[1].replace(/"(?:\\.|[^"\\])*"|`[^`]*`/g, "");
		for (const reference of expression.matchAll(/(?<![\w.])\.([a-zA-Z_]\w*)/g))
			seen.add(reference[1]);
	}

	return Array.from(seen);
}

// Nesting-aware range block extractor.
// Lazy regex fails when range body contains {{ if }}/{{ with }} blocks — it stops
// at the first {{ end }} instead of the range's closing {{ end }}.
// This walks the source character-by-character, tracking block depth.
function extractRangeBlocks(src: string): Array<{
	name: string;
	inner: string;
	start: number;
	end: number;
}> {
	const results: Array<{
		name: string;
		inner: string;
		start: number;
		end: number;
	}> = [];
	const rangeStartRe = /\{\{-?\s*range\s+\.(\w+)[^}]*\}\}/g;
	let match = rangeStartRe.exec(src);

	while (match !== null) {
		const name = match[1];
		const blockStart = match.index;
		const innerStart = match.index + match[0].length;

		let depth = 1;
		let pos = innerStart;
		let innerEnd = -1;
		let blockEnd = -1;

		const openerRe = /\{\{-?\s*(?:range|if|with|block|define)\b/g;
		const closerRe = /\{\{-?\s*end\s*-?\}\}/g;

		while (depth > 0 && pos < src.length) {
			openerRe.lastIndex = pos;
			closerRe.lastIndex = pos;
			const nextOpen = openerRe.exec(src);
			const nextClose = closerRe.exec(src);

			if (!nextClose) break;

			if (nextOpen && nextOpen.index < nextClose.index) {
				depth++;
				pos = nextOpen.index + nextOpen[0].length;
			} else {
				depth--;
				if (depth === 0) {
					innerEnd = nextClose.index;
					blockEnd = nextClose.index + nextClose[0].length;
				}
				pos = nextClose.index + nextClose[0].length;
			}
		}

		if (innerEnd !== -1) {
			results.push({
				name,
				inner: src.slice(innerStart, innerEnd),
				start: blockStart,
				end: blockEnd,
			});
			// Skip past the whole range block so nested ranges aren't double-counted.
			rangeStartRe.lastIndex = blockEnd;
		}

		match = rangeStartRe.exec(src);
	}

	return results;
}

// Parses template text into detected variable schemas.
// - {{ range .list }}...{{ end }} → list: LIST · OBJECT {fields}
// - {{ .var }} outside range → var: STRING (unknown type, user refines)
function detectVariableSchemas(
	subject: string,
	html: string,
): DetectedSchema[] {
	const combined = `${subject}\n${html}`;
	const results = new Map<string, DetectedSchema>();

	// First pass: nesting-aware range block extraction.
	const blocks = extractRangeBlocks(combined);
	for (const { name, inner } of blocks) {
		const fields = extractRefs(inner).filter((f) => f !== name);
		const props: EmailVariableSchemaProperty[] = fields.map((f) => ({
			name: f,
			type: EmailVariableType.STRING,
		}));
		results.set(name, {
			name,
			type: EmailVariableType.LIST,
			items: {
				type:
					props.length > 0
						? EmailVariableType.OBJECT
						: EmailVariableType.STRING,
				properties: props.length > 0 ? props : undefined,
			},
		});
	}

	// Strip range blocks from source (reverse order to preserve indices).
	let stripped = combined;
	const sortedBlocks = [...blocks].sort((a, b) => b.start - a.start);
	for (const { start, end } of sortedBlocks) {
		stripped = stripped.slice(0, start) + stripped.slice(end);
	}

	// Second pass: top-level refs not already covered by a range var.
	for (const name of extractRefs(stripped)) {
		if (!results.has(name)) {
			results.set(name, { name, type: EmailVariableType.STRING });
		}
	}

	return Array.from(results.values());
}

const PRIMITIVE_TYPES: EmailVariableType[] = [
	EmailVariableType.STRING,
	EmailVariableType.NUMBER,
	EmailVariableType.BOOL,
];

const LIST_ITEM_TYPES: EmailVariableType[] = [
	...PRIMITIVE_TYPES,
	EmailVariableType.OBJECT,
];

function TypeSelect({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: EmailVariableType;
	options: EmailVariableType[];
	onChange: (v: EmailVariableType) => void;
}) {
	const items = useMemo(
		() => options.map((value) => ({ value, label: value })),
		[options],
	);
	return (
		<div className="w-28 shrink-0">
			<Select
				items={items}
				value={value}
				onValueChange={(v) => onChange(v as EmailVariableType)}
				aria-label={label}
				size="sm"
			/>
		</div>
	);
}

function PropertyListEditor({
	properties,
	onChange,
}: {
	properties: EmailVariableSchemaProperty[];
	onChange: (props: EmailVariableSchemaProperty[]) => void;
}) {
	const propertyKeysRef = useRef<string[]>([]);
	propertyKeysRef.current = syncEditorKeys(
		propertyKeysRef.current,
		properties.length,
	);

	function addProp() {
		propertyKeysRef.current = [...propertyKeysRef.current, crypto.randomUUID()];
		onChange([...properties, { name: "", type: EmailVariableType.STRING }]);
	}
	function removeProp(i: number) {
		propertyKeysRef.current = propertyKeysRef.current.filter(
			(_, idx) => idx !== i,
		);
		onChange(properties.filter((_, idx) => idx !== i));
	}
	function updateProp(i: number, patch: Partial<EmailVariableSchemaProperty>) {
		onChange(properties.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
	}

	return (
		<Stack gap={2}>
			{properties.map((p, i) => (
				<Inline key={propertyKeysRef.current[i]} gap={2} wrap={false}>
					<Input
						aria-label={`Property name ${i + 1}`}
						mono
						size="sm"
						value={p.name}
						onChange={(e) => updateProp(i, { name: e.target.value })}
						placeholder="field_name"
					/>
					<TypeSelect
						label={`Type for property ${p.name || i + 1}`}
						value={p.type}
						options={PRIMITIVE_TYPES}
						onChange={(t) => updateProp(i, { type: t })}
					/>
					<IconButton
						variant="ghost"
						tone="critical"
						size="sm"
						type="button"
						icon={<TrashIcon />}
						label={`Remove field ${p.name || i + 1}`}
						onClick={() => removeProp(i)}
					/>
				</Inline>
			))}
			<Button
				variant="ghost"
				size="sm"
				type="button"
				leading={<PlusIcon />}
				onClick={addProp}
			>
				Add field
			</Button>
		</Stack>
	);
}

function VariableEditor({
	variables,
	onChange,
}: {
	variables: EmailVariableSchema[];
	onChange: (vars: EmailVariableSchema[]) => void;
}) {
	const variableKeysRef = useRef<string[]>([]);
	variableKeysRef.current = syncEditorKeys(
		variableKeysRef.current,
		variables.length,
	);

	function add() {
		variableKeysRef.current = [...variableKeysRef.current, crypto.randomUUID()];
		onChange([
			...variables,
			{ name: "", type: EmailVariableType.STRING, required: false },
		]);
	}
	function remove(i: number) {
		variableKeysRef.current = variableKeysRef.current.filter(
			(_, idx) => idx !== i,
		);
		onChange(variables.filter((_, idx) => idx !== i));
	}
	function update(i: number, patch: Partial<EmailVariableSchema>) {
		const updated = variables.map((v, idx) =>
			idx === i ? { ...v, ...patch } : v,
		);
		// When switching away from LIST/OBJECT, clear sub-schema.
		if (patch.type && patch.type !== EmailVariableType.LIST) {
			updated[i] = { ...updated[i], items: undefined };
		}
		if (patch.type && patch.type !== EmailVariableType.OBJECT) {
			updated[i] = { ...updated[i], properties: undefined };
		}
		onChange(updated);
	}

	function updateItems(i: number, patch: Partial<EmailVariableSchemaItems>) {
		const v = variables[i];
		onChange(
			variables.map((vv, idx) =>
				idx === i
					? {
							...vv,
							items: {
								...(v.items ?? { type: EmailVariableType.STRING }),
								...patch,
							},
						}
					: vv,
			),
		);
	}

	return (
		<Stack gap={3}>
			{variables.length > 0 && (
				<Card padding="none">
					<Box
						as="ul"
						aria-label="Variables"
						className="divide-y divide-border"
					>
						{variables.map((v, i) => (
							<Box as="li" key={variableKeysRef.current[i]} className="p-3">
								<Box className="flex flex-wrap items-center gap-2">
									<Box className="min-w-40 flex-1">
										<Input
											aria-label={`Variable name ${i + 1}`}
											mono
											size="sm"
											placeholder="variable_name"
											value={v.name}
											onChange={(e) => update(i, { name: e.target.value })}
										/>
									</Box>
									<TypeSelect
										label={`Type for variable ${v.name || i + 1}`}
										value={v.type}
										options={VARIABLE_TYPES}
										onChange={(t) => update(i, { type: t })}
									/>
									<Box className="shrink-0">
										<Checkbox
											label="Required"
											checked={v.required ?? false}
											onCheckedChange={(checked) =>
												update(i, { required: checked })
											}
										/>
									</Box>
									<IconButton
										variant="ghost"
										tone="critical"
										size="sm"
										type="button"
										icon={<TrashIcon />}
										label={`Remove variable ${v.name || i + 1}`}
										onClick={() => remove(i)}
									/>
								</Box>

								{v.type === EmailVariableType.LIST && (
									<Box className="pt-3 flex flex-col gap-2">
										<Inline gap={3} wrap={false}>
											<Text as="span" size="xs" tone="muted">
												Each item is
											</Text>
											<TypeSelect
												label={`Item type for variable ${v.name || i + 1}`}
												value={v.items?.type ?? EmailVariableType.STRING}
												options={LIST_ITEM_TYPES}
												onChange={(t) =>
													updateItems(i, {
														type: t,
														properties:
															t === EmailVariableType.OBJECT
																? (v.items?.properties ?? [])
																: undefined,
													})
												}
											/>
										</Inline>
										{v.items?.type === EmailVariableType.OBJECT && (
											<Box className="pl-3 border-l-2 border-border">
												<Text as="p" size="xs" tone="muted" weight="medium">
													Object fields
												</Text>
												<PropertyListEditor
													properties={v.items.properties ?? []}
													onChange={(props) =>
														updateItems(i, { properties: props })
													}
												/>
											</Box>
										)}
									</Box>
								)}

								{v.type === EmailVariableType.OBJECT && (
									<Box className="pt-3 flex flex-col gap-1.5">
										<Text as="p" size="xs" tone="muted" weight="medium">
											Properties
										</Text>
										<PropertyListEditor
											properties={v.properties ?? []}
											onChange={(props) => update(i, { properties: props })}
										/>
									</Box>
								)}
							</Box>
						))}
					</Box>
				</Card>
			)}
			<Button variant="outline" size="sm" leading={<PlusIcon />} onClick={add}>
				Add variable
			</Button>
			{variables.length > 0 && (
				<Text size="xs" tone="muted">
					Use in template: <Code>{"{{ .variable_name }}"}</Code>
					{" · "}list: <Code>{"{{ range .list }}{{ .field }}{{ end }}"}</Code>
				</Text>
			)}
		</Stack>
	);
}

function ListObjectInput({
	properties,
	value,
	onChange,
}: {
	properties: EmailVariableSchemaProperty[];
	value: string;
	onChange: (v: string) => void;
}) {
	const rowKeysRef = useRef<string[]>([]);

	function parseRows(): Record<string, string>[] {
		try {
			const parsed = JSON.parse(value);
			if (Array.isArray(parsed))
				return parsed.map((r) => {
					const row: Record<string, string> = {};
					for (const p of properties)
						row[p.name] = r[p.name] != null ? String(r[p.name]) : "";
					return row;
				});
		} catch {}
		return [];
	}

	const rows = parseRows();
	rowKeysRef.current = syncEditorKeys(rowKeysRef.current, rows.length);

	function commit(newRows: Record<string, string>[]) {
		onChange(JSON.stringify(newRows));
	}

	function addRow() {
		rowKeysRef.current = [...rowKeysRef.current, crypto.randomUUID()];
		const empty: Record<string, string> = {};
		for (const p of properties) empty[p.name] = "";
		commit([...rows, empty]);
	}

	function removeRow(i: number) {
		rowKeysRef.current = rowKeysRef.current.filter((_, idx) => idx !== i);
		commit(rows.filter((_, idx) => idx !== i));
	}

	function updateCell(rowIdx: number, col: string, val: string) {
		const newRows = rows.map((r, i) =>
			i === rowIdx ? { ...r, [col]: val } : r,
		);
		commit(newRows);
	}

	if (properties.length === 0) {
		return (
			<Textarea
				mono
				value={value}
				onChange={(e) => onChange(e.target.value)}
				placeholder='[{"field": "value"}, ...]'
				rows={3}
			/>
		);
	}

	return (
		<Stack gap={2}>
			<Card padding="none">
				<div
					className="grid border-b border-border"
					style={{
						gridTemplateColumns: `repeat(${properties.length}, minmax(0, 1fr)) 32px`,
					}}
				>
					{properties.map((p) => (
						<div key={p.name} className="truncate px-2 py-1">
							<Text as="span" size="xs" tone="muted" weight="medium">
								{p.name}
							</Text>
							<Text as="span" size="xs" tone="muted">
								{" "}
								{p.type.toLowerCase()}
							</Text>
						</div>
					))}
					<div />
				</div>
				{rows.length === 0 ? (
					<div className="px-2 py-3 text-center text-xs text-fg-muted">
						No items yet. Add a row.
					</div>
				) : (
					rows.map((row, i) => (
						<div
							key={rowKeysRef.current[i]}
							className={`grid items-center gap-1 p-1 ${i < rows.length - 1 ? "border-b border-border" : ""}`}
							style={{
								gridTemplateColumns: `repeat(${properties.length}, minmax(0, 1fr)) 32px`,
							}}
						>
							{properties.map((p) => (
								<Input
									key={p.name}
									value={row[p.name] ?? ""}
									onChange={(e) => updateCell(i, p.name, e.target.value)}
									size="sm"
									mono
									placeholder="—"
								/>
							))}
							<IconButton
								variant="ghost"
								tone="critical"
								size="sm"
								type="button"
								icon={<TrashIcon />}
								label={`Remove row ${i + 1}`}
								onClick={() => removeRow(i)}
							/>
						</div>
					))
				)}
			</Card>
			<Button
				variant="ghost"
				size="sm"
				type="button"
				leading={<PlusIcon />}
				onClick={addRow}
			>
				Add row
			</Button>
		</Stack>
	);
}

function ObjectInput({
	properties,
	value,
	onChange,
}: {
	properties: EmailVariableSchemaProperty[];
	value: string;
	onChange: (v: string) => void;
}) {
	function parseObj(): Record<string, string> {
		try {
			const parsed = JSON.parse(value);
			if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
				const out: Record<string, string> = {};
				for (const p of properties)
					out[p.name] = parsed[p.name] != null ? String(parsed[p.name]) : "";
				return out;
			}
		} catch {}
		const out: Record<string, string> = {};
		for (const p of properties) out[p.name] = "";
		return out;
	}

	const obj = parseObj();

	function updateField(key: string, val: string) {
		const newObj = { ...obj, [key]: val };
		onChange(JSON.stringify(newObj));
	}

	return (
		<Card padding="none">
			{properties.map((p, i) => (
				<div
					key={p.name}
					className={`grid items-center gap-1 p-1 ${i < properties.length - 1 ? "border-b border-border" : ""}`}
					style={{ gridTemplateColumns: "120px 1fr" }}
				>
					<div className="px-1">
						<Text as="span" size="xs" tone="muted" mono>
							{p.name}
						</Text>
					</div>
					<Input
						value={obj[p.name] ?? ""}
						onChange={(e) => updateField(p.name, e.target.value)}
						size="sm"
						mono
						placeholder="—"
						aria-label={p.name}
					/>
				</div>
			))}
		</Card>
	);
}

function ExampleVarInput({
	name,
	schema,
	value,
	onChange,
}: {
	name: string;
	schema: EmailVariableSchema | undefined;
	value: string;
	onChange: (v: string) => void;
}) {
	const type = schema?.type;
	const isListOfObject =
		type === EmailVariableType.LIST &&
		schema?.items?.type === EmailVariableType.OBJECT;
	const isObjectWithProps =
		type === EmailVariableType.OBJECT && (schema?.properties?.length ?? 0) > 0;
	const isComplexNoSchema =
		(type === EmailVariableType.LIST || type === EmailVariableType.OBJECT) &&
		!isListOfObject &&
		!isObjectWithProps;

	function typeLabel() {
		if (!type) return null;
		if (type === EmailVariableType.LIST && schema?.items) {
			const itemType = schema.items.type;
			return `LIST · ${itemType}`;
		}
		return type;
	}

	return (
		<Stack gap={2}>
			<Inline gap={2} wrap={false}>
				<Text as="span" size="xs" mono>
					{name}
				</Text>
				{typeLabel() && (
					<span className="rounded bg-sunken px-1.5 text-[10px] text-fg-muted">
						{typeLabel()}
					</span>
				)}
			</Inline>
			{isListOfObject ? (
				<ListObjectInput
					properties={schema?.items?.properties ?? []}
					value={value}
					onChange={onChange}
				/>
			) : isObjectWithProps ? (
				<ObjectInput
					properties={schema?.properties ?? []}
					value={value}
					onChange={onChange}
				/>
			) : isComplexNoSchema ? (
				<Textarea
					mono
					value={value}
					onChange={(e) => onChange(e.target.value)}
					placeholder={
						type === EmailVariableType.LIST
							? '["value1", "value2"]'
							: '{"key": "value"}'
					}
					rows={2}
				/>
			) : (
				<Input
					mono
					size="sm"
					value={value}
					onChange={(e) => onChange(e.target.value)}
					placeholder={`value for .${name}`}
				/>
			)}
		</Stack>
	);
}

/** The example with an empty value for each variable it does not have yet. */
function withEveryVariable(
	example: TemplateExample,
	names: string[],
): TemplateExample {
	const missing = names.filter((name) => !(name in (example.variables ?? {})));
	if (missing.length === 0) return example;
	return {
		...example,
		variables: {
			...example.variables,
			...Object.fromEntries(missing.map((name) => [name, ""])),
		},
	};
}

function ExampleManager({
	productId,
	templateId,
	detectedVarNames,
	variables,
	activeVarValues,
	onActiveChange,
}: {
	productId: string;
	templateId: string;
	detectedVarNames: string[];
	variables: EmailVariableSchema[];
	activeVarValues: Record<string, string>;
	onActiveChange: (vals: Record<string, string>) => void;
}) {
	const queryClient = useQueryClient();
	const queryOptions = {
		path: { product_id: productId, email_template_id: templateId },
	};

	const { data, isError, refetch } = useQuery(
		getEmailTemplateExamplesOptions(queryOptions),
	);

	const [examples, setExamples] = useState<TemplateExample[]>([]);
	const [activeId, setActiveId] = useState<string | null>(null);
	const [saveStatus, setSaveStatus] = useState<
		"idle" | "saving" | "saved" | "error"
	>("idle");
	const [rawMode, setRawMode] = useState(false);
	const [rawText, setRawText] = useState("");
	const [rawError, setRawError] = useState<string | null>(null);
	const [hydrated, setHydrated] = useState(false);
	const examplesEdited = useRef(false);
	const schemaNames = useMemo(() => variables.map((v) => v.name), [variables]);

	useEffect(() => {
		if (!data || examplesEdited.current) return;
		const loaded = (data.examples ?? []).map((each) =>
			withEveryVariable(each, schemaNames),
		);
		const active = loaded.find((each) => each.id === activeId) ?? loaded[0];
		setExamples(loaded);
		setActiveId(active?.id ?? null);
		if (active || activeId)
			onActiveChange(stringifyExampleValues(active?.variables ?? {}));
		setRawText(JSON.stringify(active?.variables ?? {}, null, 2));
		setHydrated(true);
	}, [activeId, data, onActiveChange, schemaNames]);

	const { mutate: saveExamples } = useMutation({
		...saveEmailTemplateExamplesMutation(),
		onMutate: () => setSaveStatus("saving"),
		onSuccess: async (saved) => {
			setSaveStatus("saved");
			await storeSaved<TemplateExampleListResponse>(
				queryClient,
				getEmailTemplateExamplesQueryKey({
					path: { product_id: productId, email_template_id: templateId },
				}),
				saved,
			);
			setTimeout(() => setSaveStatus("idle"), 2000);
		},
		onError: () => setSaveStatus("error"),
	});

	function handleSelectExample(id: string) {
		setActiveId(id);
		setRawMode(false);
		setRawError(null);
		const ex = examples.find((e) => e.id === id);
		onActiveChange(stringifyExampleValues(ex?.variables ?? {}));
	}

	function handleNewExample() {
		examplesEdited.current = true;
		const id = `ex-${Date.now().toString(36)}`;
		const prefilled: Record<string, unknown> = {};
		for (const name of detectedVarNames) prefilled[name] = "";
		const newEx: TemplateExample = {
			id,
			name: "New example",
			variables: prefilled,
		};
		const updated = [...examples, newEx];
		setExamples(updated);
		setActiveId(id);
		setRawMode(false);
		setRawError(null);
		onActiveChange(Object.fromEntries(detectedVarNames.map((n) => [n, ""])));
	}

	function handleDeleteExample(id: string) {
		examplesEdited.current = true;
		const updated = examples.filter((e) => e.id !== id);
		setExamples(updated);
		if (activeId === id) {
			const next = updated[0] ?? null;
			setActiveId(next?.id ?? null);
			setRawMode(false);
			setRawError(null);
			onActiveChange(stringifyExampleValues(next?.variables ?? {}));
		}
	}

	function handleNameChange(id: string, name: string) {
		examplesEdited.current = true;
		setExamples((prev) => prev.map((e) => (e.id === id ? { ...e, name } : e)));
	}

	function handleVarChange(varName: string, value: string) {
		examplesEdited.current = true;
		setExamples((prev) =>
			prev.map((e) => {
				if (e.id !== activeId) return e;
				return { ...e, variables: { ...e.variables, [varName]: value } };
			}),
		);
		onActiveChange({ ...activeVarValues, [varName]: value });
	}

	function handleRawChange(text: string) {
		examplesEdited.current = true;
		setRawText(text);
		try {
			const parsed = JSON.parse(text);
			if (
				typeof parsed !== "object" ||
				Array.isArray(parsed) ||
				parsed === null
			) {
				setRawError("Must be a JSON object { ... }");
				return;
			}
			setRawError(null);
			setExamples((prev) =>
				prev.map((e) => (e.id === activeId ? { ...e, variables: parsed } : e)),
			);
			onActiveChange(stringifyExampleValues(parsed));
		} catch (err: unknown) {
			setRawError(err instanceof Error ? err.message : "Invalid JSON");
		}
	}

	const activeExample = examples.find((e) => e.id === activeId) ?? null;
	// Union: detected from template + any extra keys already saved in the example.
	const savedKeys = Object.keys(activeExample?.variables ?? {});
	const varNames = Array.from(new Set([...detectedVarNames, ...savedKeys]));

	function toggleRawMode(on: boolean) {
		if (on && activeExample) {
			setRawText(JSON.stringify(activeExample.variables ?? {}, null, 2));
			setRawError(null);
		}
		setRawMode(on);
	}

	function handleSave() {
		saveExamples({
			path: queryOptions.path,
			body: { examples },
		});
	}

	useEffect(() => {
		if (!hydrated) return;
		let activePatched: Record<string, unknown> | null = null;
		setExamples((prev) => {
			let didPatch = false;
			const nextExamples = prev.map((ex) => {
				const patched = withEveryVariable(ex, schemaNames);
				if (patched === ex) return ex;
				didPatch = true;
				if (ex.id === activeId) activePatched = patched.variables;
				return patched;
			});

			return didPatch ? nextExamples : prev;
		});
		if (activePatched) onActiveChange(stringifyExampleValues(activePatched));
	}, [activeId, hydrated, onActiveChange, schemaNames]);

	return (
		<Stack gap={6}>
			<Inline justify="between" gap={4}>
				<Text tone="muted">Named variable sets for preview and test sends</Text>
				<Button
					leading={<PlusIcon />}
					variant="outline"
					size="sm"
					onClick={handleNewExample}
					disabled={!hydrated}
				>
					New example
				</Button>
			</Inline>

			{!hydrated || examples.length === 0 ? (
				<EmptyState
					size="sm"
					headingLevel={2}
					icon={<FileTextIcon />}
					title={
						hydrated
							? "No examples yet"
							: isError
								? "Could not load examples."
								: "Loading examples…"
					}
					description={
						hydrated
							? "Create an example to pre-fill variables for preview and test sends"
							: isError
								? "Retry to load your saved examples before editing"
								: "Saved examples will be available once loading completes"
					}
					actions={
						!hydrated && isError ? (
							<Button
								variant="outline"
								size="sm"
								onClick={() => void refetch()}
							>
								Retry
							</Button>
						) : undefined
					}
				/>
			) : (
				<Box className="flex flex-col gap-3 sm:flex-row">
					<Box className="w-full sm:w-44 sm:shrink-0">
						<Box className="text-xs font-medium text-fg-muted mb-1.5 px-1">
							Examples ({examples.length})
						</Box>
						<Stack gap={1}>
							{examples.map((ex) => (
								<Button
									variant={activeId === ex.id ? "soft" : "ghost"}
									tone={activeId === ex.id ? "accent" : "neutral"}
									aria-pressed={activeId === ex.id}
									size="sm"
									type="button"
									key={ex.id}
									leading={<FileTextIcon />}
									onClick={() => handleSelectExample(ex.id)}
								>
									{ex.name || "Unnamed"}
								</Button>
							))}
						</Stack>
					</Box>

					{activeExample && (
						<Box className="flex-1 flex flex-col gap-3">
							<Inline gap={3} wrap={false}>
								<Input
									size="sm"
									value={activeExample.name}
									onChange={(e) =>
										handleNameChange(activeExample.id, e.target.value)
									}
									placeholder="Example name"
								/>
								<Button
									leading={<CodeIcon />}
									variant="ghost"
									size="sm"
									onClick={() => toggleRawMode(!rawMode)}
								>
									{rawMode ? "Form" : "Raw"}
								</Button>
								<IconButton
									tone="critical"
									icon={<TrashIcon />}
									label="Delete example"
									variant="ghost"
									size="sm"
									onClick={() => handleDeleteExample(activeExample.id)}
								/>
							</Inline>

							{rawMode ? (
								<Stack gap={2}>
									<Textarea
										mono
										value={rawText}
										onChange={(e) => handleRawChange(e.target.value)}
										spellCheck={false}
										placeholder='{"userName": "Alice", "orderTotal": 99.99}'
									/>
									{rawError && (
										<Alert tone="critical" title="Invalid example JSON">
											{rawError}
										</Alert>
									)}
								</Stack>
							) : varNames.length === 0 ? (
								<Box className="py-6 text-center">
									<Text size="xs" tone="muted">
										No variables detected yet. Add{" "}
										<Code>{"{{ .varName }}"}</Code> to your template.
									</Text>
								</Box>
							) : (
								<Stack gap={4}>
									{varNames.map((name) => {
										const schema = variables.find((v) => v.name === name);
										return (
											<ExampleVarInput
												key={name}
												name={name}
												schema={schema}
												value={activeVarValues[name] ?? ""}
												onChange={(v) => handleVarChange(name, v)}
											/>
										);
									})}
								</Stack>
							)}
						</Box>
					)}
				</Box>
			)}

			<Inline gap={3} wrap={false}>
				<Button
					variant="solid"
					tone="accent"
					leading={<FloppyDiskIcon />}
					size="sm"
					onClick={handleSave}
					disabled={!hydrated}
					loading={saveStatus === "saving"}
				>
					Save examples
				</Button>
				{saveStatus === "saved" && (
					<Text as="span" size="sm" tone="success">
						<CheckIcon aria-hidden /> Saved
					</Text>
				)}
				{saveStatus === "error" && (
					<Text as="span" size="sm" tone="critical">
						<WarningCircleIcon aria-hidden /> Save failed
					</Text>
				)}
			</Inline>
		</Stack>
	);
}

function TestSendDialog({
	productId,
	templateId,
	variables,
	activeVarValues,
	lacksEmailIntegration,
}: {
	productId: string;
	templateId: string;
	variables: EmailVariableSchema[];
	activeVarValues: Record<string, string>;
	lacksEmailIntegration: boolean;
}) {
	const [open, setOpen] = useState(false);
	const [toAddress, setToAddress] = useState("");
	const [varValues, setVarValues] = useState<Record<string, string>>({});
	const [result, setResult] = useState<{ status: string; id: string } | null>(
		null,
	);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		setVarValues(activeVarValues);
	}, [activeVarValues]);

	const { mutate, isPending } = useMutation({
		...sendEmailMutation(),
		onSuccess: (data) => {
			setResult({ status: data.status, id: data.id });
			setError(null);
		},
		onError: (err) => {
			setError(getApiErrorMessage(err) ?? NO_ANSWER);
			setResult(null);
		},
	});

	function handleSend(e: React.FormEvent) {
		e.preventDefault();
		setError(null);
		setResult(null);

		// For any field left blank, fall back to the loaded example values
		// (the first example is pre-loaded when one exists) before validating,
		// so a required variable only errors when neither the form nor an
		// example provides a value.
		const effective: Record<string, string> = {};
		for (const v of variables) {
			const entered = varValues[v.name] ?? "";
			effective[v.name] =
				entered.trim() !== "" ? entered : (activeVarValues[v.name] ?? "");
		}

		const missing = variables
			.filter((v) => v.required && (effective[v.name] ?? "").trim() === "")
			.map((v) => v.name);
		if (missing.length > 0) {
			setError(`Fill required variable(s): ${missing.join(", ")}`);
			return;
		}

		setVarValues(effective);
		mutate({
			path: { product_id: productId },
			body: {
				template_id: templateId,
				to_address: toAddress,
				variables: buildVarsPayload(effective, variables),
				use_draft: true,
			},
		});
	}

	const trigger = (
		<Button
			variant="outline"
			size="sm"
			aria-disabled={lacksEmailIntegration || undefined}
			onClick={() => !lacksEmailIntegration && setOpen(true)}
		>
			Send test
		</Button>
	);

	return (
		<>
			{lacksEmailIntegration ? (
				<Tooltip
					side="bottom"
					content="No active SMTP integration. Go to Integrations → SMTP email to configure one."
				>
					{trigger}
				</Tooltip>
			) : (
				trigger
			)}
			<Dialog
				open={open}
				onOpenChange={(o) => {
					setOpen(o);
					if (!o) {
						setResult(null);
						setError(null);
					}
				}}
				size="lg"
				title="Send test email"
				onSubmit={handleSend}
				footer={
					<>
						<DialogClose>Cancel</DialogClose>
						<Button
							variant="solid"
							tone="accent"
							type="submit"
							loading={isPending}
						>
							Send
						</Button>
					</>
				}
			>
				<Stack gap={4}>
					<Field label="Recipient">
						<Input
							type="email"
							required
							value={toAddress}
							onChange={(e) => setToAddress(e.target.value)}
							placeholder="you@example.com"
						/>
					</Field>
					{variables.length > 0 && (
						<Stack gap={3}>
							<Text as="span" weight="medium">
								Variables
							</Text>
							{variables.map((v) => (
								<Inline key={v.name} gap={3} wrap={false}>
									<Text as="span" size="xs" tone="muted" mono>
										{v.name}
									</Text>
									<Input
										aria-label={`Value for ${v.name}`}
										placeholder={v.required ? "required" : "optional"}
										value={varValues[v.name] ?? ""}
										onChange={(e) =>
											setVarValues((prev) => ({
												...prev,
												[v.name]: e.target.value,
											}))
										}
									/>
								</Inline>
							))}
						</Stack>
					)}
					{error && (
						<Alert
							tone="critical"
							live="assertive"
							title="The test email was not sent"
						>
							{error}
						</Alert>
					)}
					{result && (
						<Alert tone="success" title="Test email sent">
							Sent — status: <strong>{result.status}</strong> (ID: {result.id})
						</Alert>
					)}
				</Stack>
			</Dialog>
		</>
	);
}

// Parse string values to typed payloads.
// LIST/OBJECT schema types are always parsed. Values that look like JSON
// arrays/objects are also parsed regardless of schema — handles cases where
// the schema type hasn't been set yet (e.g. steps before "Push to Variables").
function buildVarsPayload(
	values: Record<string, string>,
	schemas: EmailVariableSchema[],
): Record<string, unknown> {
	const vars: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(values)) {
		if (v === "") continue;
		const schema = schemas.find((s) => s.name === k);
		const isTyped =
			schema?.type === EmailVariableType.LIST ||
			schema?.type === EmailVariableType.OBJECT ||
			schema?.type === EmailVariableType.NUMBER ||
			schema?.type === EmailVariableType.BOOL;
		const trimmed = v.trimStart();
		const looksLikeJson = trimmed.startsWith("[") || trimmed.startsWith("{");
		if (isTyped || looksLikeJson) {
			try {
				vars[k] = JSON.parse(v);
			} catch {
				vars[k] = v;
			}
		} else {
			vars[k] = v;
		}
	}
	return vars;
}

function PreviewPane({
	productId,
	templateId,
	variables,
	draftVersion,
	activeVarValues,
}: {
	productId: string;
	templateId: string;
	variables: EmailVariableSchema[];
	draftVersion: EmailTemplateVersionResponse | null;
	activeVarValues: Record<string, string>;
}) {
	const [preview, setPreview] = useState<{
		subject: string;
		body_html: string;
		warnings: string[];
	} | null>(null);
	const [previewError, setPreviewError] = useState<string | null>(null);
	const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const previewRequest = useMemo(
		() => ({
			body: {
				variables: buildVarsPayload(activeVarValues, variables),
				use_published: false as const,
			},
			draftSnapshotKey: draftVersion?.updated_at ?? null,
		}),
		[activeVarValues, draftVersion?.updated_at, variables],
	);

	const { mutate: runPreview, isPending: isPreviewing } = useMutation({
		...previewEmailTemplateMutation(),
		onSuccess: (data) => {
			setPreview({
				subject: data.subject,
				body_html: data.body_html,
				warnings: data.warnings ?? [],
			});
			setPreviewError(null);
		},
		onError: (err) => {
			setPreviewError(getApiErrorMessage(err) ?? NO_ANSWER);
			setPreview(null);
		},
	});

	const runPreviewRef = useRef(runPreview);
	runPreviewRef.current = runPreview;

	// Auto-refresh: triggers when draft is saved (draftVersion changes) or active var values change.
	useEffect(() => {
		if (debounceTimer.current) clearTimeout(debounceTimer.current);
		debounceTimer.current = setTimeout(() => {
			runPreviewRef.current({
				path: { product_id: productId, email_template_id: templateId },
				body: previewRequest.body,
			});
		}, 500);
		return () => {
			if (debounceTimer.current) clearTimeout(debounceTimer.current);
		};
	}, [previewRequest, productId, templateId]);

	function handlePreview() {
		if (debounceTimer.current) clearTimeout(debounceTimer.current);
		runPreview({
			path: { product_id: productId, email_template_id: templateId },
			body: previewRequest.body,
		});
	}

	const previewWarningKeys = (() => {
		const warningKeyCounts = new Map<string, number>();

		return (
			preview?.warnings.map((warning) => {
				const nextCount = warningKeyCounts.get(warning) ?? 0;
				warningKeyCounts.set(warning, nextCount + 1);
				return `${warning}-${nextCount}`;
			}) ?? []
		);
	})();

	const frame = (html: string) => (
		<Card padding="sm">
			<div className="h-[60dvh] min-h-96 overflow-hidden rounded-md">
				<iframe
					title="Email preview"
					srcDoc={html}
					className="h-full w-full"
					style={{ backgroundColor: "#fff" }}
					sandbox="allow-same-origin"
				/>
			</div>
		</Card>
	);

	return (
		<Stack gap={4}>
			<Inline justify="between" gap={4}>
				<Button
					onClick={handlePreview}
					size="sm"
					variant="outline"
					loading={isPreviewing}
				>
					Refresh preview
				</Button>
				{isPreviewing && (
					<Text as="span" size="xs" tone="muted">
						Rendering…
					</Text>
				)}
			</Inline>
			{previewError && (
				<Alert
					tone="critical"
					live="assertive"
					title="The preview was not rendered"
				>
					{previewError}
				</Alert>
			)}
			{preview ? (
				<Stack gap={3}>
					<Text as="div" size="sm">
						<Text as="span" weight="medium">
							Subject:{" "}
						</Text>
						<Text as="span" tone="muted">
							{preview.subject}
						</Text>
					</Text>
					{preview.warnings.length > 0 && (
						<Alert
							tone="warning"
							title={`${preview.warnings.length} render warning${
								preview.warnings.length > 1 ? "s" : ""
							}`}
						>
							<Stack gap={1} as="ul">
								{preview.warnings.map((w, i) => (
									<Text
										as="span"
										key={previewWarningKeys[i] ?? `${w}-${i}`}
										mono
									>
										· {w}
									</Text>
								))}
							</Stack>
						</Alert>
					)}
					{frame(preview.body_html)}
				</Stack>
			) : draftVersion ? (
				frame(draftVersion.body_html)
			) : (
				<Card>
					<EmptyState
						size="sm"
						headingLevel={2}
						title="No preview yet"
						description="The preview shows this template filled with the selected example."
					/>
				</Card>
			)}
		</Stack>
	);
}

/** Whether the record was read since this page opened: until then it can be the copy kept from the last visit. */
function useIsReadAgain({ dataUpdatedAt }: { dataUpdatedAt: number }) {
	const [keptSince] = useState(dataUpdatedAt);
	return dataUpdatedAt !== keptSince;
}

function isSameDraft(
	one: EmailTemplateDraftUpdateRequest,
	other: EmailTemplateDraftUpdateRequest,
): boolean {
	// The API leaves out what is false or empty in a variable, such as `required` or `properties`.
	const [key, otherKey] = [one, other].map(
		({ subject, body_html, variables }) =>
			hashKey(
				JSON.parse(
					JSON.stringify({ subject, body_html, variables }, (_, field) =>
						field === false || field?.length === 0 ? undefined : field,
					),
				),
			),
	);
	return key === otherKey;
}

export function EmailTemplateBuilder({
	productId,
	templateId,
}: {
	productId: string;
	templateId: string;
}) {
	const toast = useToast();
	const queryClient = useQueryClient();
	const isPreviewInTab = !useMediaQuery("(min-width: 1280px)");
	const [chosenSection, setChosenSection] = useState("content");
	const section =
		chosenSection === "preview" && !isPreviewInTab ? "content" : chosenSection;

	const path = { product_id: productId, email_template_id: templateId };
	const templateQuery = useQuery({
		...getEmailTemplateOptions({ path }),
		queryFn: ({ signal }) => unwrapQuery(getEmailTemplate({ path, signal })),
	});
	const template = templateQuery.data;

	const draftQuery = useQuery({
		...getEmailTemplateDraftOptions({ path }),
		queryFn: ({ signal }) =>
			unwrapQuery(getEmailTemplateDraft({ path, signal })),
	});
	const draft = draftQuery.data;

	const { data: integrations } = useQuery(
		listIntegrationInstancesOptions({ path: { product_id: productId } }),
	);

	// Unknown until the list loads: only a loaded list can say that none is there.
	const lacksEmailIntegration =
		integrations !== undefined &&
		!integrations.items.some(
			(i) => i.provider_type === IntegrationProviderType.SMTP && i.is_enabled,
		);

	const [name, setName] = useState("");
	const [subject, setSubject] = useState("");
	const [bodyHtml, setBodyHtml] = useState("");
	const [variables, setVariables] = useState<EmailVariableSchema[]>([]);
	const [activeVarValues, setActiveVarValues] = useState<
		Record<string, string>
	>({});
	const [saveState, setSaveState] = useState<
		"idle" | "saving" | "saved" | "error"
	>("idle");
	const [publishError, setPublishError] = useState<string | null>(null);

	const draftEdited = useRef(false);
	const nameEdited = useRef(false);

	// The stored versions that the person's edits are made on.
	const [seenName, setSeenName] = useState<string>();
	const [seenDraft, setSeenDraft] = useState<EmailTemplateDraftUpdateRequest>();

	function showStoredName(stored: EmailTemplateResponse) {
		setName(stored.name ?? "");
		setSeenName(stored.name);
	}

	function showStoredDraft(stored: EmailTemplateVersionResponse) {
		setSubject(stored.subject ?? "");
		setBodyHtml(stored.body_html ?? "");
		setVariables(stored.variables ?? []);
		setSeenDraft(stored);
	}

	// biome-ignore lint/correctness/useExhaustiveDependencies: only a new answer is copied
	useEffect(() => {
		if (template && !nameEdited.current) showStoredName(template);
	}, [template]);

	const nameScope = `email-name-${templateId}`;
	const draftScope = `email-draft-${templateId}`;
	const isSavingIn = (scope: string) => ({
		predicate: (mutation: Mutation) => mutation.options.scope?.id === scope,
	});
	const isSavingName = useIsMutating(isSavingIn(nameScope)) > 0;
	const isSavingDraft = useIsMutating(isSavingIn(draftScope)) > 0;

	// The save made on leaving can still be on its way. A read that answers before it holds the text from before it.
	const isDraftBeforeOwnSave = isSavingDraft && !!seenDraft;
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a new answer is copied
	useEffect(() => {
		if (draft && !draftEdited.current && !isDraftBeforeOwnSave)
			showStoredDraft(draft);
	}, [draft, isDraftBeforeOwnSave]);

	const isNameChangedElsewhere =
		nameEdited.current &&
		!isSavingName &&
		![seenName, name].includes(template?.name);
	const isDraftChangedElsewhere =
		draftEdited.current &&
		!isSavingDraft &&
		!!draft &&
		!!seenDraft &&
		!isSameDraft(draft, seenDraft) &&
		!isSameDraft(draft, { subject, body_html: bodyHtml, variables });
	const isChangedElsewhere = isNameChangedElsewhere || isDraftChangedElsewhere;

	const isTemplateReadAgain = useIsReadAgain(templateQuery);
	const isDraftReadAgain = useIsReadAgain(draftQuery);
	const isReadAgain = isTemplateReadAgain && isDraftReadAgain;

	// A save replaces what is stored, so it waits while that may be a version the person has not seen.
	const isSaveHeld = !isReadAgain || isChangedElsewhere;
	const saveHeld = useRef(isSaveHeld);
	saveHeld.current = isSaveHeld;

	const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const unsavedDraft = useRef<EmailTemplateDraftUpdateRequest | null>(null);
	const nameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const unsavedName = useRef<string | null>(null);

	const { mutate: saveMeta } = useMutation({
		...updateEmailTemplateMutation(),
		// One rename at a time, so an older one never lands after a newer one.
		scope: { id: nameScope },
		// Offline it waits for the network: nobody presses a button to send it again.
		networkMode: "online",
		onSuccess: async (saved) => {
			setSeenName(saved.name);
			await storeSaved<EmailTemplateResponse>(
				queryClient,
				getEmailTemplateQueryKey({
					path: { product_id: productId, email_template_id: templateId },
				}),
				saved,
			);
			invalidateEmailTemplates(queryClient, productId);
		},
		onError: (err) =>
			toast.show({
				tone: "critical",
				title: "The template was not renamed",
				description: getApiErrorMessage(err) ?? "Try again.",
			}),
	});

	function saveUnsavedName() {
		if (nameTimer.current) clearTimeout(nameTimer.current);
		if (saveHeld.current || unsavedName.current === null) return;
		saveMeta({
			path: { product_id: productId, email_template_id: templateId },
			body: { name: unsavedName.current },
		});
		unsavedName.current = null;
	}

	function handleNameChange(val: string) {
		nameEdited.current = true;
		unsavedName.current = val;
		setName(val);
		if (nameTimer.current) clearTimeout(nameTimer.current);
		nameTimer.current = setTimeout(saveUnsavedName, 800);
	}

	const { mutateAsync: saveDraft } = useMutation({
		...updateEmailTemplateDraftMutation(),
		// One save at a time, so an older one never lands after a newer one.
		scope: { id: draftScope },
		// Offline it waits for the network: nobody presses a button to send it again.
		networkMode: "online",
		onMutate: () => setSaveState("saving"),
		onSuccess: async (saved) => {
			setSaveState("saved");
			setSeenDraft(saved);
			await storeSaved<EmailTemplateVersionResponse>(
				queryClient,
				getEmailTemplateDraftQueryKey({
					path: { product_id: productId, email_template_id: templateId },
				}),
				saved,
			);
			setTimeout(() => setSaveState("idle"), 2000);
		},
		onError: () => setSaveState("error"),
	});

	async function saveUnsavedDraft() {
		if (saveTimer.current) clearTimeout(saveTimer.current);
		const body = unsavedDraft.current;
		if (saveHeld.current || !body) return;
		await saveDraft({
			path: { product_id: productId, email_template_id: templateId },
			body,
		});
		if (unsavedDraft.current === body) unsavedDraft.current = null;
	}

	const saveOnLeaving = useRef(() => {});
	saveOnLeaving.current = () => {
		const body = unsavedDraft.current;
		if (saveHeld.current || !body) return;
		queryClient.setQueryData<EmailTemplateVersionResponse>(
			getEmailTemplateDraftQueryKey({
				path: { product_id: productId, email_template_id: templateId },
			}),
			(stored) => stored && { ...stored, ...body },
		);
		// A reload shows the stored draft again when this save fails.
		saveUnsavedDraft().catch(() => {});
	};
	useEffect(() => () => saveOnLeaving.current(), []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the wait ends, not at each edit
	useEffect(() => {
		if (isSaveHeld) return;
		saveUnsavedName();
		saveUnsavedDraft().catch(() => {});
	}, [isSaveHeld]);

	function keepMyChanges() {
		if (isNameChangedElsewhere) {
			unsavedName.current = name;
			setSeenName(template?.name);
		}
		if (isDraftChangedElsewhere) {
			unsavedDraft.current = { subject, body_html: bodyHtml, variables };
			setSeenDraft(draft);
		}
	}

	function discardMyChanges() {
		unsavedName.current = null;
		unsavedDraft.current = null;
		nameEdited.current = false;
		draftEdited.current = false;
		if (template) showStoredName(template);
		if (draft) showStoredDraft(draft);
	}

	const hasHeldEdits =
		isSaveHeld &&
		(unsavedName.current !== null || unsavedDraft.current !== null);
	const blocker = useBlocker({
		shouldBlockFn: ({ current, next }) =>
			hasHeldEdits && current.pathname !== next.pathname,
		enableBeforeUnload: () => hasHeldEdits,
		withResolver: true,
	});

	// A link followed during the wait goes through once the edits are saved.
	useEffect(() => {
		if (blocker.status === "blocked" && !hasHeldEdits) blocker.proceed();
	}, [blocker, hasHeldEdits]);

	function scheduleSave(s: string, h: string, v: EmailVariableSchema[]) {
		draftEdited.current = true;
		unsavedDraft.current = { subject: s, body_html: h, variables: v };
		if (saveTimer.current) clearTimeout(saveTimer.current);
		saveTimer.current = setTimeout(() => {
			// The status next to the title reports a failed save.
			saveUnsavedDraft().catch(() => {});
		}, 800);
	}

	function handleSubjectChange(val: string) {
		setSubject(val);
		scheduleSave(val, bodyHtml, variables);
	}
	function handleBodyHtmlChange(val: string) {
		setBodyHtml(val);
		scheduleSave(subject, val, variables);
	}
	function handleVariablesChange(v: EmailVariableSchema[]) {
		setVariables(v);
		scheduleSave(subject, bodyHtml, v);
	}

	const { mutate: publish, isPending: isPublishing } = useMutation({
		mutationFn: async () => {
			await saveUnsavedDraft();
			await publishEmailTemplate({
				path: { product_id: productId, email_template_id: templateId },
				throwOnError: true,
			});
		},
		onSuccess: () => {
			setPublishError(null);
			queryClient.invalidateQueries({
				queryKey: getEmailTemplateQueryKey({
					path: { product_id: productId, email_template_id: templateId },
				}),
			});
			invalidateEmailTemplates(queryClient, productId);
		},
		onError: (err) => {
			setPublishError(getApiErrorMessage(err) ?? NO_ANSWER);
		},
	});

	const detectedSchemas = detectVariableSchemas(subject, bodyHtml);
	const detectedVarNames = detectedSchemas.map((s) => s.name);

	const isEdited = draftEdited.current || nameEdited.current;
	if (isMissingRecord(templateQuery.error) && (!template || !isEdited)) {
		return (
			<Page title="Email template">
				<Alert tone="critical" title="Template not found">
					This email template does not exist or was deleted.
				</Alert>
			</Page>
		);
	}

	// The editor saves by itself. Without the stored draft it would start empty
	// and replace that draft with the first letter typed.
	if (!template || !draft) {
		const unread = [templateQuery, draftQuery].filter((query) => !query.data);
		const failed = unread.find((query) => query.error);
		return (
			<Page title="Email template">
				{failed ? (
					<LoadError
						title="The email template did not load"
						error={failed.error}
						onRetry={() => {
							for (const query of unread) void query.refetch();
						}}
					/>
				) : (
					<Stack gap={3} aria-busy="true">
						<Skeleton width="1/2" />
						<Skeleton height="xl" />
					</Stack>
				)}
			</Page>
		);
	}

	const failedReload = [templateQuery, draftQuery].find(
		(query) => query.isError,
	);

	const detectedPanel = (() => {
		const schemaNames = new Set(variables.map((v) => v.name));
		const unpushed = detectedSchemas.filter((s) => !schemaNames.has(s.name));
		if (unpushed.length === 0) return null;

		const toVariable = (s: DetectedSchema): EmailVariableSchema => ({
			name: s.name,
			type: s.type,
			required: false,
			items: s.items,
		});

		return (
			<Card
				padding="sm"
				title="Detected in template"
				headingLevel={2}
				actions={
					<Button
						variant="outline"
						size="sm"
						onClick={() =>
							handleVariablesChange([...variables, ...unpushed.map(toVariable)])
						}
					>
						Push all ({unpushed.length})
					</Button>
				}
			>
				<Stack gap={1}>
					{unpushed.map((s) => {
						const isListObj =
							s.type === EmailVariableType.LIST &&
							s.items?.type === EmailVariableType.OBJECT;
						const fields = isListObj ? (s.items?.properties ?? []) : [];
						return (
							<Button
								width="fill"
								variant="ghost"
								size="sm"
								type="button"
								key={s.name}
								leading={<PlusIcon />}
								onClick={() =>
									handleVariablesChange([...variables, toVariable(s)])
								}
							>
								<Inline gap={2} wrap>
									<Text as="span" size="xs" mono>
										{s.name}
									</Text>
									<span className="rounded border border-border bg-sunken px-1.5 text-[10px] text-fg-muted">
										{s.type === EmailVariableType.LIST && s.items
											? `LIST · ${s.items.type}`
											: s.type}
									</span>
									{fields.map((f) => (
										<span
											key={f.name}
											className="rounded bg-sunken px-1 font-mono text-[10px] text-fg-muted"
										>
											{f.name}
										</span>
									))}
								</Inline>
							</Button>
						);
					})}
				</Stack>
			</Card>
		);
	})();

	const preview = (
		<PreviewPane
			productId={productId}
			templateId={templateId}
			variables={variables}
			draftVersion={draft}
			activeVarValues={activeVarValues}
		/>
	);

	return (
		<Page
			title={template.name || "Email template"}
			description={
				<Text as="span" mono>
					/{template.slug}
				</Text>
			}
			meta={
				<Inline gap={3}>
					{template.published_version_id ? (
						<StatusBadge tone="success">Published</StatusBadge>
					) : (
						<StatusBadge tone="warning">Draft only</StatusBadge>
					)}
					<Text as="span" size="sm" tone="muted" aria-live="polite">
						{hasHeldEdits && "Not saved yet"}
						{!hasHeldEdits && saveState === "saving" && "Saving…"}
						{!hasHeldEdits && saveState === "saved" && "Saved"}
						{!hasHeldEdits && saveState === "error" && "Save failed"}
					</Text>
				</Inline>
			}
			actions={
				<>
					<TestSendDialog
						productId={productId}
						templateId={templateId}
						variables={variables}
						activeVarValues={activeVarValues}
						lacksEmailIntegration={lacksEmailIntegration}
					/>
					<Button
						variant="solid"
						tone="accent"
						size="sm"
						onClick={() => publish()}
						loading={isPublishing}
						disabled={isSaveHeld}
					>
						Publish
					</Button>
				</>
			}
		>
			{publishError && (
				<Alert
					tone="critical"
					live="assertive"
					title="The template was not published"
				>
					{publishError}
				</Alert>
			)}

			{!isReadAgain && failedReload && (
				<LoadError
					title="Changes are not saved until the template loads again"
					error={failedReload.error}
					onRetry={() => {
						for (const query of [templateQuery, draftQuery])
							if (query.isError) void query.refetch();
					}}
				/>
			)}

			{isReadAgain && isChangedElsewhere && (
				<Alert
					tone="warning"
					live="assertive"
					title="This template changed elsewhere"
					action={
						<Inline gap={2}>
							<Button size="sm" onClick={keepMyChanges}>
								Keep my changes
							</Button>
							<Button size="sm" variant="ghost" onClick={discardMyChanges}>
								Discard my changes
							</Button>
						</Inline>
					}
				>
					{isDraftChangedElsewhere && "The preview shows the newer version. "}
					{isNameChangedElsewhere && `The newer name is “${template.name}”. `}
					Keep your changes to replace it, or discard them to continue from it.
				</Alert>
			)}

			{/* Two columns only where both stay readable beside the sidebar */}
			<div
				className={
					isPreviewInTab ? "grid grid-cols-1 gap-6" : "grid grid-cols-2 gap-6"
				}
			>
				<div className="min-w-0">
					<Stack gap={4}>
						<Field label="Template name">
							<Input
								value={name}
								onChange={(e) => handleNameChange(e.target.value)}
								placeholder="Template name"
							/>
						</Field>
						<Tabs value={section} onValueChange={setChosenSection}>
							<TabList label="Template sections">
								<Tab value="content">Content</Tab>
								<Tab value="variables">Variables ({variables.length})</Tab>
								<Tab value="examples">Examples</Tab>
								{isPreviewInTab && <Tab value="preview">Preview</Tab>}
							</TabList>

							<TabPanel value="content">
								<Stack gap={4}>
									<Field label="Subject">
										<Input
											mono
											value={subject}
											onChange={(e) => handleSubjectChange(e.target.value)}
											placeholder="Hello {{ .name }}"
										/>
									</Field>
									<Stack gap={2}>
										<Inline justify="between">
											<Text as="span" weight="medium">
												HTML body
											</Text>
											{bodyHtml ? (
												<CopyButton
													value={bodyHtml}
													label="Copy HTML"
													size="sm"
												/>
											) : null}
										</Inline>
										<section aria-label="HTML editor">
											<Card padding="sm">
												<div className="overflow-hidden rounded-md">
													<Editor
														language="html"
														value={bodyHtml}
														onChange={(val) => handleBodyHtmlChange(val ?? "")}
														height="60dvh"
														options={{
															minimap: { enabled: false },
															fontSize: 13,
															lineNumbers: "on",
															wordWrap: "on",
															scrollBeyondLastLine: false,
															tabSize: 2,
															automaticLayout: true,
														}}
													/>
												</div>
											</Card>
										</section>
									</Stack>
								</Stack>
							</TabPanel>

							<TabPanel value="variables">
								<Stack gap={6}>
									<Text tone="muted">
										Define the variables your template expects. These appear in
										the preview and test-send panels.
									</Text>
									{detectedPanel}
									<VariableEditor
										variables={variables}
										onChange={handleVariablesChange}
									/>
								</Stack>
							</TabPanel>

							<TabPanel value="examples" keepMounted>
								<ExampleManager
									productId={productId}
									templateId={templateId}
									detectedVarNames={detectedVarNames}
									variables={variables}
									activeVarValues={activeVarValues}
									onActiveChange={setActiveVarValues}
								/>
							</TabPanel>

							{isPreviewInTab && <TabPanel value="preview">{preview}</TabPanel>}
						</Tabs>
					</Stack>
				</div>

				{!isPreviewInTab && (
					<Stack gap={3}>
						<Text as="p" size="sm" tone="muted" weight="medium">
							Live preview
						</Text>
						{preview}
					</Stack>
				)}
			</div>

			<ConfirmDialog
				open={blocker.status === "blocked" && hasHeldEdits}
				onOpenChange={(open) => {
					if (!open && blocker.status === "blocked") blocker.reset();
				}}
				title="Leave without saving?"
				description="Your latest changes to this template will be lost."
				cancelLabel="Stay"
				confirmLabel="Discard and leave"
				onConfirm={() => blocker.proceed?.()}
			/>
		</Page>
	);
}
