// Contract every mail provider adapter implements.
// Providers know nothing about Supabase: they talk to the remote mailbox only.
import type { Address, Folder } from '#lib/types.ts';

/** Header-level data for one message, as returned by sync. */
export interface ProviderMessageHeader {
	/**
	 * Stable id within the account.
	 * gmail: the Gmail message id.
	 * imap: `${mailboxPath}:${uidValidity}:${uid}`.
	 */
	providerMessageId: string;
	threadId: string | null;
	folder: Folder;
	fromName: string | null;
	fromAddress: string; // lower-cased bare address, '' if missing
	to: Address[];
	cc: Address[];
	subject: string | null;
	/** Short plain-text preview (<= 200 chars). May be null if not cheaply available. */
	snippet: string | null;
	sentAt: Date;
	isRead: boolean;
	isStarred: boolean;
	hasAttachments: boolean;
	/** Raw List-Unsubscribe header value, e.g. "<mailto:x@y>, <https://...>" */
	listUnsubscribe: string | null;
	/** Raw List-Unsubscribe-Post header value, e.g. "List-Unsubscribe=One-Click" */
	listUnsubscribePost: string | null;
	listId: string | null;
	/** RFC 5322 Message-ID header (with angle brackets), used for replies. */
	messageIdHeader: string | null;
}

export interface ProviderAttachment {
	filename: string;
	contentType: string;
	size: number;
}

export interface ProviderMessageBody {
	html: string | null;
	text: string | null;
	attachments: ProviderAttachment[];
	/** iCal text of the message's meeting invite, if it has one (see calendar-part.ts). */
	calendar: string | null;
}

export interface SyncOptions {
	/** Max messages to pull per folder on an initial (stateless) sync. */
	initialLimit: number;
	/** Folders to sync. */
	folders: Folder[];
}

export interface SyncResult {
	/** New or changed messages (upserted by (account, providerMessageId)). */
	messages: ProviderMessageHeader[];
	/** providerMessageIds that no longer exist remotely (deleted or moved away). */
	removedIds: string[];
	/** Opaque state persisted to mail_accounts.sync_state and handed back next sync. */
	state: Record<string, unknown>;
	/** Messages still to fetch (rate-limited providers); the next sync continues with them. */
	pending?: number;
}

export interface OutgoingMessage {
	from: Address;
	to: Address[];
	cc?: Address[];
	bcc?: Address[];
	subject: string;
	text: string;
	html?: string;
	inReplyTo?: string | null;
	references?: string | null;
}

export interface MailProvider {
	/** Verify credentials and connectivity; throw a human-readable Error on failure. */
	testConnection(): Promise<void>;
	/** Incremental sync. `state` is {} on first run. */
	sync(state: Record<string, unknown>, options: SyncOptions): Promise<SyncResult>;
	getMessage(providerMessageId: string): Promise<ProviderMessageBody>;
	setFlags(providerMessageIds: string[], flags: { read?: boolean; starred?: boolean }): Promise<void>;
	/**
	 * Move messages to a folder. Returns a map old id → new id for providers where the
	 * id changes on move (IMAP), or null where the new id is unknown. Gmail returns ids unchanged.
	 */
	move(providerMessageIds: string[], to: Folder): Promise<Map<string, string | null>>;
	send(message: OutgoingMessage): Promise<void>;
	/** Release connections, if any. Always called when done. */
	close(): Promise<void>;
}

/** Decrypted credentials, by provider. */
export interface GmailCredentials {
	kind: 'gmail';
	refreshToken: string;
	accessToken?: string;
	/** epoch ms */
	expiresAt?: number;
}

export interface ServerEndpoint {
	host: string;
	port: number;
	/** true = implicit TLS (993/465); false = STARTTLS / plain upgrade */
	secure: boolean;
	user: string;
	pass: string;
}

export interface ImapCredentials {
	kind: 'imap';
	imap: ServerEndpoint;
	smtp: ServerEndpoint;
}

export type AccountCredentials = GmailCredentials | ImapCredentials;

export interface ProviderContext {
	accountEmail: string;
	/** Persist refreshed credentials (e.g. a new Gmail access token). */
	onCredentialsUpdate?: (credentials: AccountCredentials) => Promise<void>;
}
