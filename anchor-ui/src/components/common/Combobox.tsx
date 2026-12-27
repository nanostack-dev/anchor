import {
	type ComboboxProps,
	Combobox as FieldCombobox,
} from "@nanostackorg/design-system";

/**
 * Field's Combobox gives its list no name and takes none. The input points at
 * the list with `aria-controls` only while it is open, so the list gets the
 * name of the input at that moment. It keeps it while it closes.
 */
function nameTheOpenList(input: HTMLInputElement | null) {
	if (!input) return;
	const observer = new MutationObserver(() => {
		const list = document.getElementById(
			input.getAttribute("aria-controls") ?? "",
		);
		for (const attribute of ["aria-labelledby", "aria-label"]) {
			const name = input.getAttribute(attribute);
			if (name) list?.setAttribute(attribute, name);
		}
	});
	observer.observe(input, { attributeFilter: ["aria-controls"] });
	return () => observer.disconnect();
}

/** Field's Combobox with a named list. Use this one: `pnpm check:ui` refuses the other. */
export function Combobox(props: Omit<ComboboxProps, "ref">) {
	return <FieldCombobox {...props} ref={nameTheOpenList} />;
}
