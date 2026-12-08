import { Box, Heading, Stack, Text } from "@nanostackorg/design-system";
import type { ReactNode } from "react";
import { AnchorLogo } from "../brand/AnchorLogo";

export function AuthBackdrop({ children }: { children?: ReactNode }) {
	return (
		<Box className="absolute inset-0 overflow-hidden bg-subtle">{children}</Box>
	);
}
export function AuthAnchorMark({ size = "lg" }: { size?: "md" | "lg" }) {
	return (
		<Box className="text-accent-text">
			<AnchorLogo size={size === "lg" ? "hero" : "xl"} />
		</Box>
	);
}
export function AuthBrandPanel() {
	return (
		<AuthBackdrop>
			<Box className="flex h-full items-center justify-center p-12 text-center">
				<Stack gap={8} align="center">
					<AuthAnchorMark />
					<Stack gap={3} align="center">
						<Heading level={2}>Anchor</Heading>
						<Text tone="muted">
							Organizations, users and access for your products.
						</Text>
					</Stack>
				</Stack>
			</Box>
		</AuthBackdrop>
	);
}
