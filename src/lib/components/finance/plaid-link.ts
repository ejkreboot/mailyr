// Plaid Link in the browser: connects a new institution or repairs an existing connection.

const SCRIPT = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
/** The Link session in progress, kept so a bank's OAuth redirect can come back to it. */
const SESSION_KEY = 'mailyr.plaid.link';

interface LinkMetadata {
	institution?: { name?: string; institution_id?: string } | null;
}
interface LinkHandler {
	open(): void;
	destroy(): void;
}
interface LinkConfig {
	token: string;
	receivedRedirectUri?: string;
	onSuccess(publicToken: string, metadata: LinkMetadata): void;
	onExit(err: { display_message?: string | null; error_message?: string } | null): void;
}
declare global {
	interface Window {
		Plaid?: { create(config: LinkConfig): LinkHandler };
	}
}

let script: Promise<void> | undefined;

function loadScript(): Promise<void> {
	script ??= new Promise<void>((resolve, reject) => {
		if (window.Plaid) return resolve();
		const el = document.createElement('script');
		el.src = SCRIPT;
		el.onload = () => resolve();
		el.onerror = () => {
			script = undefined;
			reject(new Error('Could not load Plaid Link. Check your connection or content blocker.'));
		};
		document.head.append(el);
	});
	return script;
}

async function post(url: string, body: unknown) {
	const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data?.message ?? `Request failed (${res.status})`);
	return data;
}

export type LinkOutcome =
	| {
			status: 'connected' | 'repaired';
			institution: string | null;
			/** Item id when the institution has several accounts and the user still has to choose which to add. */
			choose?: string;
	  }
	| { status: 'closed' };

/**
 * Opens Plaid Link. With `itemId` it repairs that connection; otherwise it connects a new
 * institution, which needs `consent`: the version of the wording the account holder just
 * agreed to. `resume` continues the session a bank's OAuth redirect interrupted. Resolves once the server has stored the
 * connection (and synced it, unless accounts are still to be chosen), or when the user closes Link.
 */
export async function openPlaidLink(opts: { itemId?: string; consent?: string; resume?: boolean } = {}): Promise<LinkOutcome> {
	let session: { token: string; itemId?: string; consent?: string };
	if (opts.resume) {
		const saved = sessionStorage.getItem(SESSION_KEY);
		if (!saved) throw new Error('This bank sign-in has expired. Start again.');
		session = JSON.parse(saved);
	} else {
		session = { token: (await post('/api/finance/link-token', { itemId: opts.itemId, consent: opts.consent })).token, itemId: opts.itemId, consent: opts.consent };
		sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
	}
	await loadScript();

	return new Promise<LinkOutcome>((resolve, reject) => {
		const done = () => {
			sessionStorage.removeItem(SESSION_KEY);
			handler.destroy();
		};
		const handler = window.Plaid!.create({
			token: session.token,
			receivedRedirectUri: opts.resume ? window.location.href : undefined,
			onSuccess: async (publicToken, metadata) => {
				const institution = metadata.institution?.name ?? null;
				try {
					// A repaired connection keeps its access token: there is nothing to exchange.
					if (session.itemId) {
						await post('/api/finance/items', { itemId: session.itemId });
						resolve({ status: 'repaired', institution });
					} else {
						const res = await post('/api/finance/items', {
							publicToken,
							institution: { id: metadata.institution?.institution_id ?? null, name: institution },
							consent: session.consent
						});
						resolve({ status: 'connected', institution, choose: typeof res.choose === 'string' ? res.choose : undefined });
					}
				} catch (e) {
					reject(e);
				} finally {
					done();
				}
			},
			onExit: (err) => {
				done();
				if (err) reject(new Error(err.display_message || err.error_message || 'The bank connection did not complete.'));
				else resolve({ status: 'closed' });
			}
		});
		handler.open();
	});
}
