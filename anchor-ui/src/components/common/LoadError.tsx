import { Alert, Button } from "@nanostackorg/design-system";

/** In place of the set-up controls: a list that did not load does not say that nothing is set up. */
export function IntegrationsLoadError({ onRetry }: { onRetry: () => void }) {
	return (
		<Alert
			tone="critical"
			title="The integrations did not load"
			action={
				<Button size="sm" onClick={onRetry}>
					Try again
				</Button>
			}
		>
			Check your connection and try again.
		</Alert>
	);
}
