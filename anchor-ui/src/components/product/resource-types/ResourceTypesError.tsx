import { Alert, Button } from "@nanostackorg/design-system";

export function ResourceTypesError({ retry }: { retry: () => void }) {
	return (
		<Alert
			tone="critical"
			title="Couldn't load the resource types"
			action={
				<Button size="sm" onClick={retry}>
					Try again
				</Button>
			}
		>
			Anchor didn't answer. Check your connection and try again.
		</Alert>
	);
}
