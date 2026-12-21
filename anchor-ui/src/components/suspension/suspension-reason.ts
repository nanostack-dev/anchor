import { zSuspensionChangeRequest } from "@/client";

export const SUSPENSION_REASON_MAX_LENGTH = 500;

const suspensionChangeSchema = zSuspensionChangeRequest.superRefine(
	(value, ctx) => {
		if (value.reason.trim().length === 0) {
			ctx.addIssue({
				code: "custom",
				path: ["reason"],
				message: "Enter a reason.",
			});
		}
	},
);

export function suspensionReasonError(reason: string): string | undefined {
	const result = suspensionChangeSchema.safeParse({ reason });
	if (result.success) return undefined;
	if (result.error.issues.some((issue) => issue.code === "too_big")) {
		return `Keep the reason to ${SUSPENSION_REASON_MAX_LENGTH} characters or fewer.`;
	}
	return "Enter a reason.";
}
