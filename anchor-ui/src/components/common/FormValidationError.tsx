import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { AnyFieldApi } from "@tanstack/react-form";

/**
 * The message Field's `Field error` shows for a TanStack Form field: its
 * first validation issue, once the person has touched it.
 */
export function fieldErrorMessage(field: AnyFieldApi): string | undefined {
	if (!field.state.meta.isTouched || !field.state.meta.errors?.length)
		return undefined;
	const issues = field.state.meta.errors as (StandardSchemaV1.Issue | string)[];
	return issues
		.map((issue) =>
			typeof issue === "string" ? issue : issue.message || "Unknown error",
		)
		.join(" ");
}
