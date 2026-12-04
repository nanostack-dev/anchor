import { ThemeSettingProvider } from "@/components/layout/theme/ThemeSetting";
import { useThemeSetting } from "@/components/layout/theme/theme-setting-context";
import { DesignSystemProvider } from "@nanostackorg/design-system";
import type { ReactNode } from "react";
import { StoryLink } from "./story-link";

function ThemedProvider({ children }: { children: ReactNode }) {
	const { resolvedTheme, contrast } = useThemeSetting();
	return (
		<DesignSystemProvider
			theme={resolvedTheme}
			contrast={contrast}
			linkComponent={StoryLink}
		>
			{children}
		</DesignSystemProvider>
	);
}

/** The preview's provider: Field's with an in-memory theme, so stories never touch the stored choice. */
export function StoryProvider({ children }: { children: ReactNode }) {
	return (
		<ThemeSettingProvider persist={false} defaultTheme="light">
			<ThemedProvider>{children}</ThemedProvider>
		</ThemeSettingProvider>
	);
}
