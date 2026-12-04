import { Alert } from "@nanostackorg/design-system";

export interface FormAlertProps {
	variant?: "default" | "warning" | "info" | "success";
	title?: string;
	message?: string | null;
	id?: string;
}

const alerts = {
	default: { tone: "critical", title: "Error" },
	warning: { tone: "warning", title: "Warning" },
	info: { tone: "info", title: "Information" },
	success: { tone: "success", title: "Success" },
} as const;

export function FormAlert({
	variant = "default",
	title,
	message,
	id,
}: FormAlertProps) {
	if (!message) return null;
	const alert = alerts[variant];
	return (
		<Alert
			tone={alert.tone}
			title={title ?? alert.title}
			live={variant === "default" ? "assertive" : "polite"}
			id={id}
		>
			{message}
		</Alert>
	);
}
