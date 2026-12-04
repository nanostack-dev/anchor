import { RouterLink } from "@/components/layout/router-link";
import { DesignSystemProvider } from "@nanostackorg/design-system";
import type { ReactNode } from "react";
import { useThemeSetting } from "./theme-setting-context";

/**
 * Field's provider with the person's theme and contrast and the router's
 * link. Mounted once at the app root; dialogs, menus, sheets and toasts
 * portal inside it.
 */
export function AppDesignSystemProvider({ children }: { children: ReactNode }) {
	const { resolvedTheme, contrast } = useThemeSetting();
	return (
		<DesignSystemProvider
			theme={resolvedTheme}
			contrast={contrast}
			linkComponent={RouterLink}
		>
			{children}
		</DesignSystemProvider>
	);
}
