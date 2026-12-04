import type { AuthError } from "@/context/auth/AuthContext";
import {
	Alert,
	Button,
	Card,
	Heading,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import {
	ArrowClockwiseIcon,
	SignInIcon,
	SignOutIcon,
	WarningIcon,
	WifiSlashIcon,
} from "@phosphor-icons/react";
import type React from "react";

interface AuthErrorBoundaryProps {
	error: AuthError;
	onRetry: () => void;
	onLogout: () => void;
	children?: React.ReactNode;
}

export const AuthErrorBoundary: React.FC<AuthErrorBoundaryProps> = ({
	error,
	onRetry,
	onLogout,
	children,
}) => {
	const getErrorIcon = () =>
		error.type === "network" ? (
			<WifiSlashIcon size={20} />
		) : (
			<WarningIcon size={20} />
		);

	const getErrorTitle = () => {
		switch (error.type) {
			case "network":
				return "Connection Error";
			case "auth":
				return "Authentication Failed";
			case "tenantservice":
				return "Service Unavailable";
			case "token":
				return "Session Expired";
			default:
				return "Something went wrong";
		}
	};

	const getErrorDescription = () => {
		switch (error.type) {
			case "network":
				return "Unable to connect to the server. Please check your internet connection and try again.";
			case "auth":
				return "Your session has expired or authentication failed. Please log in again.";
			case "tenantservice":
				return "The service is temporarily unavailable. Please try again in a few moments.";
			case "token":
				return "Your session has expired. Please refresh the page or log in again.";
			default:
				return (
					error.message || "An unexpected error occurred. Please try again."
				);
		}
	};

	const shouldShowRetry = error.retryable;
	const goToLogin = () => {
		window.location.href = "/login";
	};

	return (
		<div className="flex min-h-screen items-center justify-center bg-subtle px-4 py-12 sm:px-6 lg:px-8">
			<div className="w-full max-w-md">
				<Card>
					<Stack gap={6}>
						<Stack gap={3} align="center">
							<div className="flex size-12 items-center justify-center rounded-full bg-critical-soft text-critical-text">
								{getErrorIcon()}
							</div>
							<Heading level={1}>{getErrorTitle()}</Heading>
							<Text tone="muted" size="sm">
								{getErrorDescription()}
							</Text>
						</Stack>
						<Alert tone="critical" title="Error Details">
							{error.message}
							<br />
							<Text as="span" tone="muted" size="sm">
								Occurred at: {new Date(error.timestamp).toLocaleString()}
							</Text>
						</Alert>

						<Stack gap={2}>
							{shouldShowRetry && (
								<Button
									onClick={onRetry}
									width="fill"
									variant="solid"
									tone="accent"
									leading={<ArrowClockwiseIcon />}
								>
									Try Again
								</Button>
							)}

							<Button
								onClick={onLogout}
								variant="outline"
								width="fill"
								leading={<SignOutIcon />}
							>
								Logout
							</Button>

							{error.type === "auth" && (
								<Button
									onClick={goToLogin}
									variant="soft"
									width="fill"
									leading={<SignInIcon />}
								>
									Go to Login
								</Button>
							)}
						</Stack>
					</Stack>
				</Card>
			</div>

			{children}
		</div>
	);
};
