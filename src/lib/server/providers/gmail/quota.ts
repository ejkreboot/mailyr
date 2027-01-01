// Gmail API quota: every call costs "quota units", capped per user at 6,000 a minute since
// Google's May 2026 quota change (https://developers.google.com/workspace/gmail/api/reference/quota).
// Windows are fixed minutes. Going over returns 403/429 errors that state the limit and window.

/** Default pace: 5,400 units a minute, under the 6,000 per-user limit. */
const UNITS_PER_SECOND = 90;
/** Share of a reported limit to use, leaving room for timing slack. */
const HEADROOM = 0.9;

/** Cost of a metadata/minimal messages.get, the bulk of every sync. */
export const MESSAGE_METADATA_COST = 20;

/** Cost of a request, from Google's per-method table (unlisted calls are charged 20). */
export function quotaCost(method: string, path: string, query?: URLSearchParams): number {
	if (path === '/profile') return 1;
	if (path.startsWith('/history')) return 2;
	if (path === '/messages') return method === 'GET' ? 5 : 25; // list; POST is insert
	if (path === '/messages/batchModify') return 50;
	if (path === '/messages/send') return 100;
	if (/^\/messages\/[^/]+\/modify$/.test(path)) return 5;
	if (/^\/messages\/[^/]+\/untrash$/.test(path)) return 5;
	if (/^\/messages\/[^/]+$/.test(path) && method === 'GET') {
		const format = query?.get('format') ?? 'full';
		return format === 'metadata' || format === 'minimal' ? MESSAGE_METADATA_COST : 60;
	}
	return 20; // attachments.get, trash, and anything unlisted
}

/**
 * True for the errors Google returns when a quota or rate limit is hit: 429, or 403 with reason
 * rateLimitExceeded / userRateLimitExceeded (other 403s, e.g. a disabled API, are permanent).
 */
export function isRateLimited(status: number, body: unknown): boolean {
	if (status === 429) return true;
	if (status !== 403) return false;
	const err = (body as GoogleError | null)?.error;
	if (err?.errors?.some((e) => e.reason === 'rateLimitExceeded' || e.reason === 'userRateLimitExceeded')) return true;
	if (err?.details?.some((d) => d.reason === 'RATE_LIMIT_EXCEEDED')) return true;
	return /quota exceeded|rate limit/i.test(err?.message ?? '');
}

interface GoogleError {
	error?: {
		message?: string;
		errors?: { reason?: string }[];
		details?: { reason?: string; metadata?: Record<string, string> }[];
	};
}

/**
 * What a rate-limit error says about the quota: the per-minute limit, and when the current
 * window ends (quota windows are fixed minutes, so earlier use in the same minute counts).
 */
export function rateLimitInfo(body: unknown): { perMinute: number | null; windowEndsAt: number | null } {
	const meta = (body as GoogleError | null)?.error?.details?.find((d) => d.metadata?.quota_limit_value)?.metadata;
	const limit = Number(meta?.quota_limit_value);
	const perMinute = Number.isFinite(limit) && limit > 0 && /\/min\//.test(meta?.quota_unit ?? '') ? limit : null;
	const start = Number(meta?.window_start_time);
	return { perMinute, windowEndsAt: Number.isFinite(start) && start > 0 ? (start + 60) * 1000 : null };
}

/**
 * Token bucket shared by every request for one mailbox in this process, so parallel syncs of the
 * same account draw from one budget.
 */
export class QuotaLimiter {
	private rate: number;
	private tokens: number;
	private last = Date.now();
	/** Set after a rate-limit error: nothing is sent before this time. */
	private pausedUntil = 0;

	constructor(rate = UNITS_PER_SECOND) {
		this.rate = rate;
		this.tokens = rate;
	}

	/**
	 * Waits until `cost` units are available, then spends them. The bucket holds one second's worth,
	 * which a single call can exceed (a send costs 100): that call waits for a full bucket and
	 * overdraws it, and the calls after it wait for the difference.
	 */
	async take(cost: number): Promise<void> {
		for (;;) {
			const now = Date.now();
			this.tokens = Math.min(this.rate, this.tokens + ((now - this.last) / 1000) * this.rate);
			this.last = now;
			const needed = Math.min(cost, this.rate);
			const wait = Math.max(this.pausedUntil - now, this.tokens >= needed ? 0 : ((needed - this.tokens) / this.rate) * 1000);
			if (wait <= 0) {
				this.tokens -= cost;
				return;
			}
			await new Promise((r) => setTimeout(r, Math.ceil(wait)));
		}
	}

	/** Holds every request for `ms` and empties the bucket, after Google reports a rate limit. */
	pause(ms: number) {
		this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
		this.tokens = 0;
	}

	/** Slows down to fit a per-minute limit Google reported. Never speeds up. */
	fitLimit(perMinute: number) {
		this.rate = Math.min(this.rate, (perMinute * HEADROOM) / 60);
	}
}

const limiters = new Map<string, QuotaLimiter>();

export function limiterFor(account: string): QuotaLimiter {
	const key = account.toLowerCase();
	let limiter = limiters.get(key);
	if (!limiter) limiters.set(key, (limiter = new QuotaLimiter()));
	return limiter;
}
