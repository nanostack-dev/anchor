import { expect, screen, userEvent, within } from "storybook/test";

const nounOf = (label: string) =>
	label === "ID" ? label : label.toLowerCase();

/** Opens a filter of the table and returns its dialog. The first button of that name is the filter: the others sort a column. */
export async function openFilter(canvasElement: HTMLElement, label: string) {
	const [filter] = await within(canvasElement).findAllByRole("button", {
		name: new RegExp(`^${label}(:|$)`),
	});
	await userEvent.click(filter);
	return within(
		await screen.findByRole("dialog", { name: `Filter by ${nounOf(label)}` }),
	);
}

export const searchBoxOf = (
	filter: Awaited<ReturnType<typeof openFilter>>,
	label: string,
) =>
	filter.getByRole("textbox", {
		name: `Search ${nounOf(label)} options`,
	});

/**
 * Chooses `first`, sees that `neighbour` is still offered once the table holds
 * one row, finds `second` with the search box, and chooses it too.
 */
export async function chooseTwo(
	canvasElement: HTMLElement,
	label: string,
	choice: { first: string; neighbour: string; typed: string; second: string },
) {
	const canvas = within(canvasElement);
	const filter = await openFilter(canvasElement, label);
	await userEvent.click(
		await filter.findByRole("checkbox", { name: choice.first }),
	);
	await canvas.findByText("1 total");
	await expect(
		filter.getByRole("checkbox", { name: choice.neighbour }),
	).toBeVisible();
	await userEvent.type(searchBoxOf(filter, label), choice.typed);
	await userEvent.click(
		await filter.findByRole("checkbox", { name: choice.second }),
	);
	await canvas.findByText("2 total");
	await expect(
		canvas.getByRole("button", {
			name: `${label}: ${choice.first}, ${choice.second}`,
		}),
	).toBeVisible();
	return filter;
}
