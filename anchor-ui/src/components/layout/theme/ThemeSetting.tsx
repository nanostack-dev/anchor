import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from "react";

import {
	CONTRAST_STORAGE_KEY,
	type ContrastSetting,
	type ResolvedTheme,
	THEME_STORAGE_KEY,
	type ThemeSetting,
	ThemeSettingContext,
} from "./theme-setting-context";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeSystem(onChange: () => void) {
	const query = window.matchMedia(DARK_QUERY);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}

function useSystemDark(): boolean {
	return useSyncExternalStore(
		subscribeSystem,
		() => window.matchMedia(DARK_QUERY).matches,
		() => false,
	);
}

function readStorage(key: string): string | null {
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: string) {
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// Private mode or a full quota: the choice lasts for this session only.
	}
}

function readTheme(fallback: ThemeSetting): ThemeSetting {
	const stored = readStorage(THEME_STORAGE_KEY);
	return stored === "light" || stored === "dark" || stored === "system"
		? stored
		: fallback;
}

function readContrast(): ContrastSetting {
	// 0.4 stored `high`; Field calls the same setting `more`.
	const stored = readStorage(CONTRAST_STORAGE_KEY);
	return stored === "more" || stored === "high" ? "more" : "standard";
}

export interface ThemeSettingProviderProps {
	children: ReactNode;
	/** The theme before the person picks one. */
	defaultTheme?: ThemeSetting;
	/**
	 * Keeps the setting in memory only, for stories and tests that must not read or write the
	 * person's stored choice.
	 */
	persist?: boolean;
	/** Starting contrast when `persist` is false. */
	defaultContrast?: ContrastSetting;
}

/**
 * Holds the person's theme and contrast choice, resolves `system` against the operating system,
 * and writes the result on `<html>` (`data-ns-theme`, `data-ns-contrast`) so tokens and the
 * product's `[data-ns-theme="dark"]` rules apply to the whole page. The design-system provider
 * receives the resolved values from `useThemeSetting`.
 */
export function ThemeSettingProvider({
	children,
	defaultTheme = "system",
	persist = true,
	defaultContrast = "standard",
}: ThemeSettingProviderProps) {
	const [theme, setThemeState] = useState<ThemeSetting>(() =>
		persist ? readTheme(defaultTheme) : defaultTheme,
	);
	const [contrast, setContrastState] = useState<ContrastSetting>(() =>
		persist ? readContrast() : defaultContrast,
	);
	const systemDark = useSystemDark();
	const resolvedTheme: ResolvedTheme =
		theme === "system" ? (systemDark ? "dark" : "light") : theme;

	useEffect(() => {
		const root = document.documentElement;
		root.dataset.nsTheme = resolvedTheme;
		root.dataset.nsContrast = contrast;
		root.style.colorScheme = resolvedTheme;
	}, [resolvedTheme, contrast]);

	const setTheme = useCallback(
		(next: ThemeSetting) => {
			setThemeState(next);
			if (persist) writeStorage(THEME_STORAGE_KEY, next);
		},
		[persist],
	);
	const setContrast = useCallback(
		(next: ContrastSetting) => {
			setContrastState(next);
			if (persist) writeStorage(CONTRAST_STORAGE_KEY, next);
		},
		[persist],
	);

	const value = useMemo(
		() => ({ theme, resolvedTheme, contrast, setTheme, setContrast }),
		[theme, resolvedTheme, contrast, setTheme, setContrast],
	);
	return (
		<ThemeSettingContext.Provider value={value}>
			{children}
		</ThemeSettingContext.Provider>
	);
}
