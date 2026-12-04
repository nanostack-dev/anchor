// Biome owns formatting and general lint. ESLint runs only Field's consumer
// rules and the token rules Biome cannot express, as in Echopoint.
import nanostack from "@nanostackorg/design-system/eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

// 0.3 shadcn token utilities. Field's tailwind.css resets them, so they
// compile to nothing.
const legacyTokenColor =
	"(^|[\\s:!\"'`])-?(bg|text|border|ring|outline|fill|stroke|from|via|to|decoration|divide|caret|placeholder)-(background|foreground|card|card-foreground|popover|popover-foreground|primary|primary-foreground|secondary|secondary-foreground|muted|muted-foreground|accent|accent-foreground|destructive|destructive-foreground|destructive-on-tint|input|ring|ground|surface-subtle|surface-elevated|sidebar[\\w-]*|chart-\\d[\\w-]*|(success|warning|info)(-foreground|-on-tint)?)(\\/\\d+)?(?![\\w-])";
const legacyTokenMessage =
	"A 0.3 shadcn token. Use the Field utility: text-fg-muted, bg-surface, bg-accent-solid, text-critical-text, bg-success-soft (anchor-ui/docs/ui-system.md).";
const darkVariant = "(^|[\\s\"'`])dark:";
const darkVariantMessage =
	"Field tokens switch with the theme. Delete the dark: variant.";
const paletteColor =
	"(^|[\\s:!\"'`])-?(bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|decoration|divide|accent|caret|placeholder)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(-\\d{2,3})?\\b";
const arbitraryColor = "-\\[(#|rgb|hsl|oklch|color-mix)";
const tokenOnlyMessage =
	"Use a Field token utility (bg-accent-solid, text-fg-muted, border-border-strong) instead of a raw colour.";

function restrict(pattern, message) {
	return [
		{ selector: `Literal[value=/${pattern}/]`, message },
		{ selector: `TemplateElement[value.raw=/${pattern}/]`, message },
	];
}

export default defineConfig([
	globalIgnores([
		"dist",
		"storybook-static",
		".ui-craft",
		"src/client",
		"src/routeTree.gen.ts",
		"e2e",
		"scripts",
	]),
	{
		files: ["src/**/*.{ts,tsx}", ".storybook/**/*.{ts,tsx}"],
		languageOptions: {
			parser: tseslint.parser,
			ecmaVersion: 2022,
			sourceType: "module",
			globals: globals.browser,
		},
		linterOptions: { reportUnusedDisableDirectives: "off" },
		rules: {
			"no-restricted-syntax": [
				"error",
				...restrict(paletteColor, tokenOnlyMessage),
				...restrict(arbitraryColor, tokenOnlyMessage),
				...restrict(legacyTokenColor, legacyTokenMessage),
				...restrict(darkVariant, darkVariantMessage),
			],
		},
	},
	// Field's consumer rules: no className or style on its components (Box
	// excepted), no ns-* classes or private properties, no deep imports.
	{
		...nanostack.configs.recommended,
		files: ["src/**/*.{ts,tsx}", ".storybook/**/*.{ts,tsx}"],
	},
]);
