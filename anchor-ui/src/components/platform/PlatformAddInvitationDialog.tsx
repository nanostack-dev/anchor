import { createPlatformInvitationMutation } from "@/client/@tanstack/react-query.gen";
import { fieldErrorMessage } from "@/components/common/FormValidationError";
import { generateInvitationLink } from "@/components/platform/invitationUtils";
import { getApiErrorMessage } from "@/lib/api-error";
import {
	Button,
	CopyButton,
	Dialog,
	DialogClose,
	Field,
	Input,
	Stack,
	useToast,
} from "@nanostackorg/design-system";
import { useForm } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { z } from "zod";

const invitationFormSchema = z.object({
	email: z
		.string()
		.min(1, "Email is required")
		.email("Please enter a valid email address")
		.trim(),
});

type InvitationFormData = z.infer<typeof invitationFormSchema>;

interface PlatformAddInvitationDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The element that opens the dialog; omit it to open it from elsewhere. */
	trigger?: ReactElement;
	onSuccess?: (invitation: { code: string; email: string }) => void;
}

export function PlatformAddInvitationDialog({
	open,
	onOpenChange,
	trigger,
	onSuccess,
}: PlatformAddInvitationDialogProps) {
	const toast = useToast();

	const form = useForm({
		defaultValues: {
			email: "",
		} as InvitationFormData,
		onSubmit: async ({ value }) => {
			const result = invitationFormSchema.safeParse(value);
			if (!result.success) {
				return;
			}
			createInvitation({ body: { email: value.email } });
		},
		validators: {
			onChange: invitationFormSchema,
			onSubmit: invitationFormSchema,
		},
	});

	const {
		mutate: createInvitation,
		isPending: isCreating,
		isSuccess,
		data,
		reset,
	} = useMutation({
		...createPlatformInvitationMutation(),
		onSuccess: (resp) => {
			toast.show({ tone: "success", title: "Invitation created" });
			onSuccess?.({ code: resp.code, email: form.state.values.email });
		},
		onError: (error) => {
			toast.show({
				tone: "critical",
				title: "The invitation was not created",
				description:
					getApiErrorMessage(error) ?? "The request did not finish. Try again.",
			});
		},
	});

	const invitationUrl =
		isSuccess && data
			? generateInvitationLink(
					data.tenant_id,
					form.state.values.email,
					data.code,
				)
			: null;

	const handleOpenChange = (next: boolean) => {
		onOpenChange(next);
		if (!next) {
			form.reset();
			reset();
		}
	};

	return (
		<Dialog
			open={open}
			onOpenChange={handleOpenChange}
			trigger={trigger}
			title={invitationUrl ? "Invitation link" : "Create invitation"}
			description={
				invitationUrl
					? "Send this link to the invited person. It lets them register as a platform user."
					: "Enter the email address of the person to invite. Anchor creates a link that lets them register."
			}
			dismissible={!!invitationUrl}
			onSubmit={
				invitationUrl
					? undefined
					: (event) => {
							event.preventDefault();
							event.stopPropagation();
							void form.handleSubmit();
						}
			}
			footer={
				invitationUrl ? (
					<DialogClose>Done</DialogClose>
				) : (
					<>
						<DialogClose disabled={isCreating}>Cancel</DialogClose>
						<form.Subscribe
							selector={(state) =>
								[state.canSubmit, state.isDirty, state.isValid] as const
							}
						>
							{([canSubmit, isDirty, isValid]) => (
								<Button
									variant="solid"
									tone="accent"
									type="submit"
									loading={isCreating}
									disabled={!canSubmit || !isValid || !isDirty}
								>
									Create invitation
								</Button>
							)}
						</form.Subscribe>
					</>
				)
			}
		>
			{invitationUrl ? (
				<Field label="Invitation link">
					<Input
						mono
						readOnly
						value={invitationUrl}
						trailing={<CopyButton value={invitationUrl} label="Copy" />}
					/>
				</Field>
			) : (
				<Stack gap={4}>
					<form.Field name="email">
						{(field) => (
							<Field label="Email" error={fieldErrorMessage(field)}>
								<Input
									type="email"
									placeholder="name@example.com"
									value={field.state.value}
									onValueChange={(value) => field.handleChange(value)}
									onBlur={field.handleBlur}
									disabled={isCreating}
								/>
							</Field>
						)}
					</form.Field>
				</Stack>
			)}
		</Dialog>
	);
}
