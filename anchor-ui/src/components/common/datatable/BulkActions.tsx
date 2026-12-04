import { getApiErrorMessage } from "@/lib/api-error";
import {
	Button,
	ConfirmDialog,
	Menu,
	MenuItem,
	ScrollArea,
	Spinner,
} from "@nanostackorg/design-system";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

export type DataTableBulkAction<TData> = {
	id: string;
	label: string;
	description: string;
	destructive?: boolean;
	removesRows?: boolean;
	isEligible?: (row: TData) => boolean;
	run: (row: TData) => Promise<unknown>;
};

type BulkActionsProps<TData> = {
	actions: DataTableBulkAction<TData>[];
	selectedRows: TData[];
	getRowId: (row: TData) => string;
	getRowLabel: (row: TData) => string;
	selectionScope: string;
	disabled: boolean;
	onRunningChange: (running: boolean) => void;
	onComplete: (
		succeeded: TData[],
		failed: TData[],
		action: DataTableBulkAction<TData>,
	) => Promise<void>;
};

export function BulkActions<TData>({
	actions,
	selectedRows,
	getRowId,
	getRowLabel,
	disabled,
	selectionScope,
	onRunningChange,
	onComplete,
}: BulkActionsProps<TData>) {
	type BulkRequest = {
		action: DataTableBulkAction<TData>;
		rows: TData[];
		selectionScope: string;
	};
	const [pending, setPending] = useState<BulkRequest | null>(null);
	const [shown, setShown] = useState<BulkRequest | null>(null);
	const [progress, setProgress] = useState<number | null>(null);
	const [result, setResult] = useState<{
		succeeded: number;
		failures: { id: string; label: string; message: string }[];
		refreshError?: string;
	} | null>(null);
	const running = useRef(false);

	useEffect(() => {
		setPending((current) =>
			current?.selectionScope !== selectionScope && !running.current
				? null
				: current,
		);
	}, [selectionScope]);

	const execute = async () => {
		if (!pending || running.current) return;
		running.current = true;
		onRunningChange(true);
		setProgress(0);
		setResult(null);
		const succeeded: TData[] = [];
		const failed: TData[] = [];
		const failures: { id: string; label: string; message: string }[] = [];
		for (const row of pending.rows) {
			try {
				await pending.action.run(row);
				succeeded.push(row);
			} catch (error) {
				failed.push(row);
				failures.push({
					id: getRowId(row),
					label: getRowLabel(row),
					message:
						getApiErrorMessage(error) ??
						(error instanceof Error ? error.message : "The request failed."),
				});
			}
			setProgress(succeeded.length + failed.length);
		}
		let refreshError: string | undefined;
		try {
			await onComplete(succeeded, failed, pending.action);
		} catch {
			refreshError =
				"Couldn’t refresh the table. Reload to see the latest results.";
		} finally {
			setResult({ succeeded: succeeded.length, failures, refreshError });
			setPending(null);
			setProgress(null);
			running.current = false;
			onRunningChange(false);
		}
	};

	return (
		<>
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-sm text-fg-muted">
					{selectedRows.length} selected on this page
				</span>
				<Menu
					trigger={
						<Button
							variant="outline"
							size="sm"
							disabled={disabled || selectedRows.length === 0}
							trailing={<CaretDownIcon />}
						>
							Bulk actions
						</Button>
					}
				>
					{actions.map((action) => (
						<MenuItem
							key={action.id}
							tone={action.destructive ? "critical" : "neutral"}
							disabled={selectedRows.some(
								(row) => !(action.isEligible?.(row) ?? true),
							)}
							onClick={() => {
								setResult(null);
								const request = {
									action,
									rows: [...selectedRows],
									selectionScope,
								};
								setPending(request);
								setShown(request);
							}}
						>
							{action.label}
						</MenuItem>
					))}
				</Menu>
			</div>
			{result && (
				<output className="block text-sm" aria-live="polite">
					<p>
						{result.succeeded} succeeded. {result.failures.length} failed.
					</p>
					{result.failures.length > 0 && (
						<>
							<p className="text-critical-text">
								Failed rows remain selected for retry.
							</p>
							<ScrollArea label="Failed rows" maxHeight="md">
								<ul className="text-critical-text">
									{result.failures.map((failure) => (
										<li key={failure.id}>
											{failure.label}: {failure.message}
										</li>
									))}
								</ul>
							</ScrollArea>
						</>
					)}
					{result.refreshError && (
						<p className="text-critical-text">{result.refreshError}</p>
					)}
				</output>
			)}
			<ConfirmDialog
				open={pending !== null}
				onOpenChange={(open) => {
					if (!open && !running.current) setPending(null);
				}}
				tone={shown?.action.destructive ? "critical" : "accent"}
				title={`${shown?.action.label} (${shown?.rows.length})?`}
				description={shown?.action.description}
				confirmLabel={shown?.action.label ?? "Confirm"}
				onConfirm={execute}
			>
				<ScrollArea label="Selected rows" maxHeight="md">
					<ul className="text-sm">
						{shown?.rows.map((row) => (
							<li key={getRowId(row)}>{getRowLabel(row)}</li>
						))}
					</ul>
				</ScrollArea>
				{progress !== null && (
					<output
						className="flex items-center gap-2 text-sm"
						aria-live="polite"
					>
						<Spinner /> Processed {progress} of {shown?.rows.length}
					</output>
				)}
			</ConfirmDialog>
		</>
	);
}
