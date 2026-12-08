// Finding the meeting invite in a message: the iCal data mail clients send with invitations.

/** Invites are a few KB; anything far larger is not worth reading as one. */
export const MAX_CALENDAR_BYTES = 1024 * 1024;

/**
 * Ranks a MIME part as an invite candidate: 2 for a text/calendar part (what Google, Outlook
 * and iCloud send alongside the HTML), 1 for an .ics file attachment, 0 for anything else.
 */
export function calendarRank(contentType: string | null | undefined, filename: string | null | undefined): number {
	const ct = (contentType ?? '').toLowerCase().split(';')[0].trim();
	if (ct === 'text/calendar') return 2;
	if (ct === 'application/ics' || /\.ics$/i.test(filename ?? '')) return 1;
	return 0;
}

/** The text/calendar part sent beside the message body is not an attachment the user added. */
export function isInlineCalendar(contentType: string | null | undefined, filename: string | null | undefined): boolean {
	return calendarRank(contentType, filename) === 2 && !filename;
}
