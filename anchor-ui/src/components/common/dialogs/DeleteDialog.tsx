import { getApiErrorMessage } from "@/lib/api-error";
import {
	Alert,
	ConfirmDialog,
	DescriptionItem,
	DescriptionList,
	IconButton,
	Text,
	useToast,
} from "@nanostackorg/design-system";
import { TrashIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";

interface DeleteDialogProps {
	trigger?: ReactElement;
	entityType: string;
	entityName: string;
	displayFields: Array<{
		label: string;
		value: string | ReactNode;
		condition?: boolean;
	}>;
	warningMessage?: string;
	onDelete: () => Promise<void>;
	onDeleted?: () => void;
	disabled?: boolean;
}

export function DeleteDialog({
	trigger,
	entityType,
	entityName,
	displayFields,
	warningMessage,
	onDelete,
	onDeleted,
	disabled = false,
}: DeleteDialogProps) {
	const toast = useToast();
	const noun = entityType.toLowerCase();

	const deleteMutation = useMutation({
		mutationFn: onDelete,
		onSuccess: () => {
			toast.show({ tone: "success", title: `${entityType} deleted` });
			onDeleted?.();
		},
		onError: (error: unknown) => {
			console.error(`Failed to delete ${noun}:`, error);
		},
	});

	return (
		<ConfirmDialog
			trigger={
				trigger ?? (
					<IconButton
						icon={<TrashIcon />}
						label={`Delete ${entityType}`}
						tone="critical"
						variant="outline"
						disabled={disabled}
						loading={deleteMutation.isPending}
					/>
				)
			}
			title={`Delete ${entityType}`}
			description={`Are you sure you want to delete the ${noun} "${entityName}"? This action cannot be undone and will permanently remove the ${noun}.`}
			confirmLabel={`Delete ${entityType}`}
			onConfirm={async () => {
				try {
					await deleteMutation.mutateAsync();
				} catch (error) {
					throw new Error(
						getApiErrorMessage(error) ?? `Failed to delete ${noun}`,
					);
				}
			}}
		>
			<DescriptionList layout="inline">
				{displayFields
					.filter((field) => field.condition !== false)
					.map((field) => (
						<DescriptionItem key={field.label} term={field.label}>
							{typeof field.value === "string" &&
							field.label.toLowerCase().includes("id") ? (
								<Text mono>{field.value}</Text>
							) : (
								field.value
							)}
						</DescriptionItem>
					))}
			</DescriptionList>
			{warningMessage ? <Alert tone="warning" title={warningMessage} /> : null}
		</ConfirmDialog>
	);
}
