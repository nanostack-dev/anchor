import {
	Badge,
	Box,
	Heading,
	Inline,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { AnchorLogo } from "../brand/AnchorLogo";

export function AnchorAnimatedBackdrop({ children }: { children?: ReactNode }) {
	return (
		<Box className="absolute inset-0 overflow-hidden bg-subtle">{children}</Box>
	);
}
export function FloatingAnchorMark({ size = "lg" }: { size?: "md" | "lg" }) {
	const reducedMotion = useReducedMotion();
	return (
		<motion.div
			initial={reducedMotion ? false : { opacity: 0, y: 12 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
		>
			<Box className="text-accent-text">
				<AnchorLogo size={size === "lg" ? "hero" : "xl"} />
			</Box>
		</motion.div>
	);
}
export function LoginAnimationPanel() {
	return (
		<AnchorAnimatedBackdrop>
			<Box className="flex h-full items-center justify-center p-12 text-center">
				<Stack gap={8} align="center">
					<FloatingAnchorMark />
					<Stack gap={3} align="center">
						<Heading level={2}>Anchor</Heading>
						<Text tone="muted">
							Organizations, identity &amp; access — anchored.
						</Text>
					</Stack>
					<Inline gap={2} align="center">
						<Badge tone="neutral" variant="outline">
							Identity
						</Badge>
						<Badge tone="neutral" variant="outline">
							RBAC
						</Badge>
						<Badge tone="neutral" variant="outline">
							Multi-tenancy
						</Badge>
					</Inline>
				</Stack>
			</Box>
		</AnchorAnimatedBackdrop>
	);
}
