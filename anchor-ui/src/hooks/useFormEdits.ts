import { useState } from "react";

/**
 * A form over a saved value. It keeps only what the person changed, so a reload
 * of the saved value shows in every other field and never replaces an edit.
 */
export function useFormEdits<Values extends object>(saved: Values) {
	const [edits, setEdits] = useState<Partial<Values>>({});
	const values: Values = { ...saved, ...edits };

	function setField<Name extends keyof Values>(
		name: Name,
		value: Values[Name],
	) {
		setEdits((previous) => ({ ...previous, [name]: value }));
	}

	/** Ends the edits a save sent. One changed since then stays. */
	function settle(sent: Values) {
		setEdits((previous) => {
			const next = { ...previous };
			for (const name of Object.keys(next) as (keyof Values)[])
				if (next[name] === sent[name]) delete next[name];
			return next;
		});
	}

	return {
		values,
		setField,
		settle,
		discard: () => setEdits({}),
		isEdited: (name: keyof Values) => values[name] !== saved[name],
	};
}
