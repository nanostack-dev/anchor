import { Card, Skeleton, Stack } from "@nanostackorg/design-system";
import {
	DatabaseIcon,
	ShieldCheckIcon,
	SpinnerGapIcon,
} from "@phosphor-icons/react";
import type React from "react";
import {
	AnchorAnimatedBackdrop,
	FloatingAnchorMark,
} from "./LoginAnimationPanel";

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
	const getLoadingMessage = () => {
		if (message) return message;

		if (authLoading && tenantLoading) {
			return "Initializing application...";
		}
		if (authLoading) {
			return "Verifying authentication...";
		}
		if (tenantLoading) {
			return "Checking system status...";
		}

		return "Loading...";
	};

	const getLoadingIcon = () => {
		if (authLoading && tenantLoading) {
			return <SpinnerGapIcon size={24} className="animate-spin" />;
		}
		if (authLoading) {
			return <ShieldCheckIcon size={24} className="animate-pulse" />;
		}
		if (tenantLoading) {
			return <DatabaseIcon size={24} className="animate-pulse" />;
		}

		return <SpinnerGapIcon size={24} className="animate-spin" />;
	};

	return (
		<div className="relative min-h-screen overflow-hidden">
			<AnchorAnimatedBackdrop>
				<div className="absolute inset-0 flex flex-col items-center justify-center gap-10 px-4 py-12 sm:px-6 lg:px-8">
					<FloatingAnchorMark size="md" />
					<div className="w-full max-w-sm">
						<Card
							title={getLoadingMessage()}
							description="Please wait while we set things up for you."
						>
							<Stack gap={4}>
								<div className="mx-auto flex size-12 items-center justify-center rounded-full bg-hover text-fg">
									{getLoadingIcon()}
								</div>
								<div className="flex flex-col gap-3">
									<div className="flex items-center gap-3">
										<div
											className={`size-2 rounded-full ${
												authLoading
													? "bg-accent-solid animate-pulse"
													: "bg-success-solid"
											}`}
										/>
										<span className="text-sm text-fg-muted">
											Authentication{" "}
											{authLoading ? "in progress..." : "verified"}
										</span>
									</div>

									<div className="flex items-center gap-3">
										<div
											className={`size-2 rounded-full ${
												tenantLoading
													? "bg-accent-solid animate-pulse"
													: "bg-success-solid"
											}`}
										/>
										<span className="text-sm text-fg-muted">
											System status {tenantLoading ? "checking..." : "ready"}
										</span>
									</div>
								</div>

								<div className="flex flex-col gap-2">
									<Skeleton shape="rect" height="sm" />
									<Skeleton shape="rect" height="sm" width="3/4" />
									<Skeleton shape="rect" height="sm" width="1/2" />
								</div>
							</Stack>
						</Card>
					</div>
				</div>
			</AnchorAnimatedBackdrop>
		</div>
	);
};
