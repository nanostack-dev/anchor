import { DateTime } from "../DateTime";

const dateColumn = <TKey extends string>(
	accessorKey: TKey,
	header: string,
) => ({
	accessorKey,
	header,
	cell: (info: { getValue: () => string }) => (
		<DateTime value={info.getValue()} />
	),
	enableSorting: true,
});

export const createdAtColumn = dateColumn("created_at", "Created at");
export const updatedAtColumn = dateColumn("updated_at", "Updated at");
