import { useThemeSetting } from "@/components/layout/theme/theme-setting-context";
import type { EditorProps } from "@monaco-editor/react";
import { Spinner } from "@nanostackorg/design-system";
import { Suspense, lazy } from "react";

type LocalEditorProps = Pick<
	EditorProps,
	"value" | "onChange" | "height" | "options"
> & { language?: "html" };

const Editor = lazy(async () => {
	const [reactEditor, monaco, editorWorker, htmlWorker] = await Promise.all([
		import("@monaco-editor/react"),
		import("monaco-editor/esm/vs/editor/editor.api.js"),
		import("monaco-editor/esm/vs/editor/editor.worker.js?worker"),
		import("monaco-editor/esm/vs/language/html/html.worker.js?worker"),
	]);
	await Promise.all([
		import("monaco-editor/esm/vs/basic-languages/html/html.contribution.js"),
		import("monaco-editor/esm/vs/language/html/monaco.contribution.js"),
	]);
	self.MonacoEnvironment = {
		getWorker(_moduleId, label) {
			return label === "html" || label === "handlebars" || label === "razor"
				? new htmlWorker.default()
				: new editorWorker.default();
		},
	};
	reactEditor.loader.config({ monaco });
	// Tags and attributes use the plain text colour: the extra hues of the
	// default HTML theme fail the higher-contrast setting.
	for (const [name, base, foreground] of [
		["anchor-email-light", "vs", "000000"],
		["anchor-email-dark", "vs-dark", "ffffff"],
	] as const) {
		monaco.editor.defineTheme(name, {
			base,
			inherit: true,
			rules: [
				"metatag.html",
				"metatag.content.html",
				"attribute.name.html",
			].map((token) => ({ token, foreground })),
			// Transparent surfaces let Field's frame show through, so the editor
			// takes the theme's tinted background instead of Monaco's grey.
			colors: {
				"editor.background": "#00000000",
				"editorGutter.background": "#00000000",
				"minimap.background": "#00000000",
				"editorOverviewRuler.border": "#00000000",
			},
		});
	}
	return { default: reactEditor.default };
});

export default function LocalEditor(props: LocalEditorProps) {
	const { resolvedTheme } = useThemeSetting();
	const loading = <Spinner label="Loading HTML editor" />;
	return (
		<Suspense fallback={loading}>
			<Editor
				{...props}
				language="html"
				theme={`anchor-email-${resolvedTheme}`}
				loading={loading}
			/>
		</Suspense>
	);
}
