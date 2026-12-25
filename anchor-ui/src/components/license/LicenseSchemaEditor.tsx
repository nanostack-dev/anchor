import {
	Field,
	Inline,
	SegmentedControl,
	Stack,
	Text,
	Textarea,
} from "@nanostackorg/design-system";
import { CodeIcon as Code2, RowsIcon as Rows3 } from "@phosphor-icons/react";
import { useState } from "react";

import { LicenseSchemaFieldsEditor } from "./LicenseSchemaFieldsEditor";
import { LicenseSchemaTextEditor } from "./LicenseSchemaTextEditor";
import type { FieldRow } from "./license-schema-draft";
import { serializeSchemaDsl } from "./license-schema-dsl";

export type SchemaEditorMode = "visual" | "text";

interface LicenseSchemaEditorProps {
	description: string;
	onDescriptionChange: (description: string) => void;
	fields: FieldRow[];
	onFieldsChange: (fields: FieldRow[]) => void;
	errors?: Record<string, string>;
	/** Raised when the text mode holds source the parser cannot read. */
	onSourceInvalidChange?: (invalid: boolean) => void;
	disabled?: boolean;
	defaultMode?: SchemaEditorMode;
}

/**
 * The license schema editor body: the same draft, in whichever representation
 * suits the operator.
 *
 * Visual mode teaches the grammar — the type list and each type's rules are
 * discoverable without documentation. Text mode is faster once the grammar is
 * known, which for this surface is after the first schema. Both write the same
 * `FieldRow[]`, so switching mid-draft loses nothing.
 */
export function LicenseSchemaEditor({
	description,
	onDescriptionChange,
	fields,
	onFieldsChange,
	errors,
	onSourceInvalidChange,
	disabled,
	defaultMode = "visual",
}: LicenseSchemaEditorProps) {
	const [mode, setMode] = useState<SchemaEditorMode>(defaultMode);
	const [source, setSource] = useState(() => serializeSchemaDsl(fields));
	const [sourceUnreadable, setSourceUnreadable] = useState(false);

	// The draft is the source of truth. Entering text mode renders it; leaving
	// keeps whatever the last successful parse produced, which the text editor
	// has already pushed up. A line the parser cannot read is not in the draft,
	// so text mode is left only once every line reads.
	const switchMode = (next: SchemaEditorMode) => {
		if (next === mode) return;
		if (next === "text") setSource(serializeSchemaDsl(fields));
		setMode(next);
	};

	return (
		<Stack gap={4}>
			<Field label="Schema description" optional>
				<Textarea
					value={description}
					onValueChange={onDescriptionChange}
					placeholder="What this product's license schema is for"
					rows={2}
					disabled={disabled}
				/>
			</Field>

			<Stack gap={2}>
				<Inline gap={3} justify="between">
					<Text as="span" weight="medium">
						Fields
					</Text>
					<SegmentedControl
						size="sm"
						label="Editor mode"
						value={mode}
						onValueChange={(next) => switchMode(next as SchemaEditorMode)}
						items={[
							{
								value: "visual",
								label: "Visual",
								icon: <Rows3 />,
								disabled: sourceUnreadable,
							},
							{ value: "text", label: "Text", icon: <Code2 /> },
						]}
					/>
				</Inline>

				{mode === "visual" ? (
					<LicenseSchemaFieldsEditor
						fields={fields}
						onChange={onFieldsChange}
						errors={errors}
						disabled={disabled}
					/>
				) : (
					<LicenseSchemaTextEditor
						value={source}
						onValueChange={setSource}
						onParsed={(rows, hasErrors) => {
							onFieldsChange(rows);
							setSourceUnreadable(hasErrors);
							onSourceInvalidChange?.(hasErrors);
						}}
						disabled={disabled}
					/>
				)}
			</Stack>
		</Stack>
	);
}
