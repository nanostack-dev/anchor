import { useEffect } from "react";
import { useThemeSetting } from "./theme-setting-context";

function isEditableTarget(target: EventTarget | null) {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target.isContentEditable ||
		target.closest("input, textarea, select, [contenteditable='true']") !== null
	);
}

/** `d` switches between light and dark outside text fields, as in Echopoint. */
export function ThemeShortcut() {
	const { resolvedTheme, setTheme } = useThemeSetting();
	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (
				event.repeat ||
				event.metaKey ||
				event.ctrlKey ||
				event.altKey ||
				isEditableTarget(event.target) ||
				event.key.toLowerCase() !== "d"
			) {
				return;
			}
			setTheme(resolvedTheme === "dark" ? "light" : "dark");
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [resolvedTheme, setTheme]);
	return null;
}
