import {
	IconButton,
	Menu,
	MenuCheckboxItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
} from "@nanostackorg/design-system";
import { Desktop, Moon, Sun } from "@phosphor-icons/react";
import type { ReactNode } from "react";

import { type ThemeSetting, useThemeSetting } from "./theme-setting-context";

const ICONS: Record<ThemeSetting, ReactNode> = {
	light: <Sun />,
	dark: <Moon />,
	system: <Desktop />,
};

/** The top bar's theme control: light, dark or system, and higher contrast. */
export function ThemeMenu() {
	const { theme, setTheme, contrast, setContrast } = useThemeSetting();
	return (
		<Menu
			align="end"
			trigger={
				<IconButton
					variant="ghost"
					size="lg"
					icon={ICONS[theme]}
					label="Theme"
				/>
			}
		>
			<MenuRadioGroup
				label="Theme"
				value={theme}
				onValueChange={(value) => setTheme(value as ThemeSetting)}
			>
				<MenuRadioItem value="light">Light</MenuRadioItem>
				<MenuRadioItem value="dark">Dark</MenuRadioItem>
				<MenuRadioItem value="system">System</MenuRadioItem>
			</MenuRadioGroup>
			<MenuSeparator />
			<MenuCheckboxItem
				checked={contrast === "more"}
				onCheckedChange={(checked) =>
					setContrast(checked ? "more" : "standard")
				}
			>
				Higher contrast
			</MenuCheckboxItem>
		</Menu>
	);
}
