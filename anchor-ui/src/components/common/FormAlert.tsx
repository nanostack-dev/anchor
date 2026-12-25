import { Alert } from "@nanostackorg/design-system";

export interface FormAlertProps {
	title?: string;
	message?: string | null;
}

export function FormAlert({ title = "Error", message }: FormAlertProps) {
	if (!message) return null;
	return (
		<Alert tone="critical" title={title} live="assertive">
			{message}
		</Alert>
	);
}
