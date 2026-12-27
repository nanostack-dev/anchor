import { describeQueryError } from "@/lib/http-query-error";
import { Alert, Button } from "@nanostackorg/design-system";

/** In place of what did not load: a failed list is not an empty one. */
export function LoadError({
	title,
	error,
	onRetry,
}: { title: string; error?: unknown; onRetry: () => void }) {
	return (
		<Alert
			tone="critical"
			title={title}
			action={
				<Button size="sm" onClick={onRetry}>
					Try again
				</Button>
			}
		>
			{describeQueryError(error)}
		</Alert>
	);
}
