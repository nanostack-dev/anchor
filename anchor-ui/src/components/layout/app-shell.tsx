import { AnchorLogo } from "@/components/brand/AnchorLogo";
import { cn } from "@/lib/utils";
import {
	AppShell as FieldAppShell,
	type AppShellProps as FieldAppShellProps,
} from "@nanostackorg/design-system";
import type { ReactNode } from "react";

type AppShellProps = Pick<
	FieldAppShellProps,
	| "children"
	| "sidebar"
	| "collapsed"
	| "defaultCollapsed"
	| "onCollapsedChange"
>;

/**
 * Field's app shell with Anchor's mark in the small-screen top bar. Pass the
 * sidebar as `sidebar` (usually `<AppSidebar />`). The same frame as
 * Echopoint's (apps/frontend/src/shell/app-shell.tsx).
 */
export function AppShell({ children, ...props }: AppShellProps) {
	return (
		<FieldAppShell brand={<AnchorLogo size="lg" label="Anchor" />} {...props}>
			{children}
		</FieldAppShell>
	);
}

/**
 * The column beside the sidebar. Field's shell lets the window scroll. Below
 * 768 px Field's own top bar sits above it, so the column fills what is left.
 */
export function AppShellInset({ children }: { children: ReactNode }) {
	return (
		<div
			data-slot="app-shell-inset"
			className="flex min-h-[calc(100dvh-var(--ns-size-topbar))] min-w-0 flex-col md:min-h-dvh"
		>
			{children}
		</div>
	);
}

/** The product top bar: scope switcher, page title and menus. */
export function AppShellTopbar({ children }: { children: ReactNode }) {
	return (
		<header className="sticky top-0 z-(--ns-z-sticky) flex h-(--ns-size-topbar) shrink-0 items-center border-b border-border-subtle bg-canvas px-4 max-md:static">
			{children}
		</header>
	);
}

/** The region under the top bar that holds the page. */
export function AppShellContent({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			data-slot="app-shell-content"
			className={cn("flex min-h-0 min-w-0 flex-1 flex-col", className)}
		>
			{children}
		</div>
	);
}
