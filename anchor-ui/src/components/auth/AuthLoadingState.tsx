import { Card, Stack } from "@nanostackorg/design-system";
import { SpinnerGapIcon } from "@phosphor-icons/react";
import type React from "react";
import { AuthAnchorMark, AuthBackdrop } from "./AuthBrandPanel";

interface AuthLoadingStateProps {
	authLoading: boolean;
	tenantLoading: boolean;
	message?: string;
}

export const AuthLoadingState: React.FC<AuthLoadingStateProps> = ({
	authLoading,
	tenantLoading,
	message,
}) => {
	return (
		<div className="relative min-h-screen overflow-hidden">
			<AuthBackdrop>
				<div className="absolute inset-0 flex flex-col items-center justify-center gap-10 px-4 py-12 sm:px-6 lg:px-8">
					<AuthAnchorMark size="md" />
					<div className="w-full max-w-sm">
						<Card title={message ?? "Opening Anchor…"}>
							<Stack gap={4}>
								<div className="mx-auto flex size-12 items-center justify-center rounded-full bg-hover text-fg">
									<SpinnerGapIcon size={24} className="animate-spin" />
								</div>
								<div className="flex flex-col gap-3">
									<LoadingStep
										pending={authLoading}
										pendingLabel="Checking your session…"
										doneLabel="Session checked"
									/>
									<LoadingStep
										pending={tenantLoading}
										pendingLabel="Checking platform setup…"
										doneLabel="Platform ready"
									/>
								</div>
							</Stack>
						</Card>
					</div>
				</div>
			</AuthBackdrop>
		</div>
	);
};

function LoadingStep({
	pending,
	pendingLabel,
	doneLabel,
}: {
	pending: boolean;
	pendingLabel: string;
	doneLabel: string;
}) {
	return (
		<div className="flex items-center gap-3">
			<div
				className={`size-2 rounded-full ${
					pending ? "bg-accent-solid animate-pulse" : "bg-success-solid"
				}`}
			/>
			<span className="text-sm text-fg-muted">
				{pending ? pendingLabel : doneLabel}
			</span>
		</div>
	);
}
