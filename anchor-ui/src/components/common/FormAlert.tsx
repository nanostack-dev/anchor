import { Alert } from "@nanostackorg/design-system";
import { useEffect, useRef } from "react";

export interface FormAlertProps {
	title?: string;
	message?: string | null;
}

/** Scrolls itself into view: a form taller than its dialog would hide it. */
export function FormAlert({ title = "Error", message }: FormAlertProps) {
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (message) place.current?.scrollIntoView({ block: "nearest" });
	}, [message]);

	if (!message) return null;
	return (
		<div ref={place}>
			<Alert tone="critical" title={title} live="assertive">
				{message}
			</Alert>
		</div>
	);
}
