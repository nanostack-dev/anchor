import type { Preview } from "@storybook/react-vite";
import { createElement } from "react";
import { StoryProvider } from "../src/lib/storybook/story-provider";

import "../src/styles.css";

/**
 * Stories render in the light theme through an in-memory theme setting; the
 * app's light, dark and higher-contrast themes come from Field's tokens, so
 * stories never author `dark:` classes. See `anchor-ui/AGENTS.md`.
 */
const preview: Preview = {
	decorators: [
		(Story) => createElement(StoryProvider, null, createElement(Story)),
	],
	parameters: {
		layout: "centered",
		controls: {
			matchers: {
				color: /(background|color)$/i,
				date: /Date$/i,
			},
		},
		a11y: {
			test: "error",
			config: {
				rules: [
					{
						// Base UI's focus guards are aria-hidden with tabindex 0 by
						// design: they catch Tab to keep focus inside an open popup.
						// axe flags them whenever a check lands while one is mounted.
						id: "aria-hidden-focus",
						selector: '[aria-hidden="true"]:not([data-base-ui-focus-guard])',
					},
				],
			},
		},
	},
};

export default preview;
