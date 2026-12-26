import dayjs from "dayjs";

/** Anchor's one date-and-time format, for example "4 December 2026 14:20". */
export function formatDateTime(value: string | number | Date): string {
	return dayjs(value).format("D MMMM YYYY H:mm");
}

/** The same without the time, for a date the hour adds nothing to. */
export function formatDate(value: string | number | Date): string {
	return dayjs(value).format("D MMMM YYYY");
}

/** A date and time that never wraps, for table cells and metadata lines. */
export function DateTime({ value }: { value: string | number | Date }) {
	return (
		<time dateTime={dayjs(value).toISOString()} className="whitespace-nowrap">
			{formatDateTime(value)}
		</time>
	);
}
