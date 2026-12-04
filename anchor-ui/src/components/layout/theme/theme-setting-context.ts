import { createContext, useContext } from "react";

/** What the person picked. `system` follows the operating system. */
export type ThemeSetting = "light" | "dark" | "system";
/** The theme on screen. */
export type ResolvedTheme = "light" | "dark";
export type ContrastSetting = "standard" | "more";

/**
 * Storage keys. `index.html` reads the same keys before the first paint, so a change here goes
 * there too.
 */
export const THEME_STORAGE_KEY = "nanostack-theme";
export const CONTRAST_STORAGE_KEY = "nanostack-theme-contrast";

export interface ThemeSettingValue {
	theme: ThemeSetting;
	resolvedTheme: ResolvedTheme;
	contrast: ContrastSetting;
	setTheme: (theme: ThemeSetting) => void;
	setContrast: (contrast: ContrastSetting) => void;
}

export const ThemeSettingContext = createContext<ThemeSettingValue | null>(
	null,
);

/** The person's theme setting. Outside `ThemeSettingProvider` it is a fixed light theme. */
export function useThemeSetting(): ThemeSettingValue {
	return useContext(ThemeSettingContext) ?? FALLBACK;
}

const FALLBACK: ThemeSettingValue = {
	theme: "light",
	resolvedTheme: "light",
	contrast: "standard",
	setTheme: () => {},
	setContrast: () => {},
};
