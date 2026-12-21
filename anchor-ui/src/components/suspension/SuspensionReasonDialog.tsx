import type { Suspension } from "@/client";
import { FormAlert } from "@/components/common/FormAlert";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Button,
	Dialog,
	DialogClose,
	Divider,
	Field,
	Stack,
	Textarea,
} from "@nanostackorg/design-system";
import { type ReactNode, useRef, useState } from "react";
import { SuspensionRecord } from "./SuspensionStatus";
import {
	SUSPENSION_REASON_MAX_LENGTH,
	suspensionReasonError,
} from "./suspension-reason";

export type SuspensionAction = "suspend" | "reactivate";

const reasonAudience: Record<SuspensionAction, string> = {
	suspend: "Platform users see it with your email and the date.",
	reactivate: "Kept with the record of this change.",
};

interface SuspensionReasonDialogProps {
	action: SuspensionAction;
	title: string;
	consequence: string;
	confirmLabel: string;
	onOpenChange: (open: boolean) => void;
	onConfirm: (reason: string) => Promise<"close" | "stay">;
	failureMessage: string;
	record?: Suspension | null;
	children?: ReactNode;
	outcome?: ReactNode;
	confirmDisabled?: boolean;
}

export function SuspensionReasonDialog({
	action,
	title,
	consequence,
	confirmLabel,
	onOpenChange,
	onConfirm,
	failureMessage,
	record,
	children,
	outcome,
	confirmDisabled = false,
}: SuspensionReasonDialogProps) {
	const [reason, setReason] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const [pending, setPending] = useState(false);
	const [requestError, setRequestError] = useState<string | null>(null);
	const reasonField = useRef<HTMLTextAreaElement>(null);

	const reasonError = submitted ? suspensionReasonError(reason) : undefined;

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!pending) onOpenChange(open);
			}}
			dismissible={false}
			title={title}
			description={consequence}
			initialFocus={reasonField}
			onSubmit={async (event) => {
				event.preventDefault();
				setSubmitted(true);
				if (pending || confirmDisabled || suspensionReasonError(reason)) return;
				setPending(true);
				setRequestError(null);
				try {
					const next = await onConfirm(reason.trim());
					if (next === "close") onOpenChange(false);
				} catch (error) {
					setRequestError(
						getApiErrorMessage(error) ?? "Nothing changed. Try again.",
					);
				} finally {
					setPending(false);
				}
			}}
			footer={
				<>
					<DialogClose disabled={pending} />
					<Button
						type="submit"
						variant="solid"
						tone={action === "suspend" ? "critical" : "accent"}
						loading={pending}
						disabled={confirmDisabled}
					>
						{confirmLabel}
					</Button>
				</>
			}
		>
			<Stack gap={4}>
				{record ? (
					<>
						<SuspensionRecord suspension={record} />
						<Divider />
					</>
				) : null}
				{children}
				<Field
					label="Reason"
					description={`${reasonAudience[action]} ${reason.length} of ${SUSPENSION_REASON_MAX_LENGTH} characters.`}
					error={reasonError}
				>
					<Textarea
						ref={reasonField}
						value={reason}
						onValueChange={setReason}
						maxLength={SUSPENSION_REASON_MAX_LENGTH}
						rows={3}
						maxRows={8}
					/>
				</Field>
				<FormAlert title={failureMessage} message={requestError} />
				{outcome}
			</Stack>
		</Dialog>
	);
}
