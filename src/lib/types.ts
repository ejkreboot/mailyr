// Shared types, safe for client and server.

export type ProviderKind = 'gmail' | 'imap';
export type Folder = 'inbox' | 'sent' | 'archive' | 'trash' | 'spam' | 'drafts';
export const FOLDERS: Folder[] = ['inbox', 'sent', 'archive', 'spam', 'trash'];

export interface Address {
	name?: string | null;
	address: string;
}

/** Row in public.mail_accounts (no credentials, ever). */
export interface MailAccount {
	id: string;
	user_id: string;
	provider: ProviderKind;
	email: string;
	display_name: string | null;
	color: string;
	sync_state: Record<string, unknown>;
	last_synced_at: string | null;
	sync_error: string | null;
	created_at: string;
}

/** Row in public.messages. */
export interface MessageRow {
	id: string;
	user_id: string;
	account_id: string;
	provider_message_id: string;
	thread_id: string | null;
	folder: Folder;
	from_name: string | null;
	from_address: string;
	from_domain: string;
	to_addresses: Address[];
	cc_addresses: Address[];
	subject: string | null;
	snippet: string | null;
	sent_at: string;
	is_read: boolean;
	is_starred: boolean;
	has_attachments: boolean;
	list_unsubscribe: string | null;
	list_unsubscribe_post: string | null;
	list_id: string | null;
	message_id_header: string | null;
	created_at: string;
}

/** Row in public.sender_summary view. */
export interface SenderSummary {
	user_id: string;
	from_address: string;
	from_name: string | null;
	from_domain: string;
	message_count: number;
	unread_count: number;
	inbox_count: number;
	last_sent_at: string;
	first_sent_at: string;
	can_unsubscribe: boolean;
	is_mailing_list: boolean;
	account_ids: string[];
	unsubscribe_status: 'pending' | 'success' | 'failed' | 'manual' | null;
	rule: 'block' | 'allow' | null;
}

export type UnsubscribeMethod = 'one-click' | 'mailto' | 'http';
export type UnsubscribeStatus = 'pending' | 'success' | 'failed' | 'manual';

/** Bulk/message action vocabulary used by POST /api/messages. */
export type MessageAction =
	| { type: 'move'; to: 'inbox' | 'archive' | 'trash' | 'spam' }
	| { type: 'read'; value: boolean }
	| { type: 'star'; value: boolean };

// ── Calendar ────────────────────────────────────────────────────────

export type CalendarKind = 'local' | 'ical';

/** Row in public.calendars. */
export interface CalendarRow {
	id: string;
	user_id: string;
	kind: CalendarKind;
	name: string;
	color: string;
	/** Feed URL, iCal subscriptions only. */
	url: string | null;
	last_synced_at: string | null;
	sync_error: string | null;
	created_at: string;
}

/**
 * Row in public.calendar_events. Instants are UTC ISO strings. All-day events are UTC
 * midnights with an exclusive end; render them by their UTC date.
 */
export interface CalendarEvent {
	id: string;
	calendar_id: string;
	external_id: string | null;
	title: string;
	location: string | null;
	description: string | null;
	all_day: boolean;
	starts_at: string;
	ends_at: string;
}

/** A meeting invite in an email, and what adding it to the local calendar would change. */
export interface InvitePreview {
	/** Name of the calendar it goes into. */
	calendar: string;
	added: number;
	/** Stored events whose details would change. */
	updated: number;
	removed: number;
	/** The invite only cancels: it carries no events of its own. */
	cancellation: boolean;
	/** The next occurrence (else the first); for a cancellation, the stored event it removes. */
	event: Pick<CalendarEvent, 'title' | 'location' | 'all_day' | 'starts_at' | 'ends_at'> | null;
	occurrences: number;
	/** Month of `event` in the calendar, `YYYY-MM`. */
	month: string | null;
}

// ── To-dos ──────────────────────────────────────────────────────────

/** Row in public.todos, in list order. */
export interface Todo {
	id: string;
	title: string;
}
