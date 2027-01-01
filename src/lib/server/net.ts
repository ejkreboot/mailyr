// SSRF guard for outbound connections to addresses that users or senders supply: mail servers,
// calendar feeds and unsubscribe links.
// Only node: imports here, so it can be unit-tested with plain `node`.
import { lookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { pipeline, type Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip } from 'node:zlib';

export const IMAP_PORTS: readonly number[] = [143, 993];
export const SMTP_PORTS: readonly number[] = [25, 465, 587, 2525];

/** Its message is fixed and safe to show to the user. */
export class BlockedHostError extends Error {
	name = 'BlockedHostError';
}

const NOT_ALLOWED = 'That server address isn’t allowed.';
const NOT_FOUND = 'Couldn’t find that server.';

/** [network, prefix length] for every IPv4 range that is not globally routable. */
const BLOCKED_V4: [string, number][] = [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 4],
	['240.0.0.0', 4]
];

function v4ToInt(ip: string): number {
	return ip.split('.').reduce((n, octet) => n * 256 + Number(octet), 0);
}

function isPublicV4(ip: string): boolean {
	const n = v4ToInt(ip);
	return !BLOCKED_V4.some(([base, bits]) => {
		const size = 2 ** (32 - bits);
		return Math.floor(n / size) === Math.floor(v4ToInt(base) / size);
	});
}

/** Expands an address already validated by isIP() into its 8 16-bit groups. */
function v6Groups(ip: string): number[] {
	const parse = (part: string): number[] =>
		part
			? part.split(':').flatMap((g) => {
					if (!g.includes('.')) return [parseInt(g, 16)];
					const n = v4ToInt(g);
					return [Math.floor(n / 0x10000), n % 0x10000];
				})
			: [];
	const [left, right] = ip.split('::');
	const head = parse(left);
	if (right === undefined) return head;
	const tail = parse(right);
	return [...head, ...Array<number>(8 - head.length - tail.length).fill(0), ...tail];
}

function isPublicV6(ip: string): boolean {
	const g = v6Groups(ip);
	const embeddedV4 = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
	// ::ffff:0:0/96 (IPv4-mapped) and 64:ff9b::/96 (NAT64) are judged by the IPv4 address inside.
	const mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
	const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0);
	if (mapped || nat64) return isPublicV4(embeddedV4());
	// Everything else must be global unicast (2000::/3). That excludes ::, ::1, fc00::/7,
	// fe80::/10, fec0::/10, ff00::/8 and the other special-purpose blocks.
	if ((g[0] & 0xe000) !== 0x2000) return false;
	if (g[0] === 0x2002) return false; // 6to4
	if (g[0] === 0x2001 && g[1] === 0x0000) return false; // Teredo
	if (g[0] === 0x2001 && g[1] === 0x0002 && g[2] === 0) return false; // benchmarking
	if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentation
	if (g[0] === 0x3fff && (g[1] & 0xf000) === 0) return false; // documentation
	return true;
}

/** False for anything that is not a globally routable IP address. */
export function isPublicAddress(ip: string): boolean {
	if (ip.includes('%')) return false; // zone ids only make sense for local addresses
	const family = isIP(ip);
	if (family === 4) return isPublicV4(ip);
	if (family === 6) return isPublicV6(ip);
	return false;
}

/**
 * Resolves a user-supplied host to an address that is safe to connect to. Callers must connect
 * to the returned address, not to the name, or DNS rebinding gets around the check.
 */
export async function resolvePublicHost(host: string): Promise<{ address: string; family: 4 | 6 }> {
	const name = String(host ?? '').trim();
	if (!name || name.length > 253 || !/^[A-Za-z0-9._:-]+$/.test(name)) throw new BlockedHostError(NOT_ALLOWED);

	const literal = isIP(name);
	if (literal) {
		if (!isPublicAddress(name)) throw new BlockedHostError(NOT_ALLOWED);
		return { address: name, family: literal === 6 ? 6 : 4 };
	}
	// Not an IP literal, so no colons. A numeric last label (127.1, 2130706433, 0x7f.1) is no
	// real host name, but the system resolver would read it as an IPv4 address.
	const lastLabel = name.replace(/\.$/, '').split('.').pop() ?? '';
	if (name.includes(':') || /^(\d+|0x[0-9a-f]*)$/i.test(lastLabel)) throw new BlockedHostError(NOT_ALLOWED);

	let found: { address: string; family: number }[];
	try {
		found = await lookup(name, { all: true });
	} catch {
		throw new BlockedHostError(NOT_FOUND);
	}
	if (!found.length) throw new BlockedHostError(NOT_FOUND);
	// One non-public answer rejects the name: we never pick a "good" one out of a mixed set.
	if (!found.every((a) => isPublicAddress(a.address))) throw new BlockedHostError(NOT_ALLOWED);
	// All are safe; prefer IPv4 since only one is dialled and many hosts have no IPv6 route.
	const pick = found.find((a) => a.family === 4) ?? found[0];
	return { address: pick.address, family: pick.family === 6 ? 6 : 4 };
}

export interface PublicResponse {
	status: number;
	headers: IncomingHttpHeaders;
	/** Decompressed. Read it or destroy() it: until then the connection stays open. */
	body: Readable;
}

/**
 * One HTTP(S) request to a URL that isn't trusted. The host is resolved and checked once and the
 * connection goes to that address, which fetch() can't promise: it looks the name up again, and
 * by then the answer can be a private address. Redirects are returned, not followed, so that
 * each hop comes back through here.
 */
export async function requestPublicUrl(
	url: URL,
	init: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string; signal: AbortSignal }
): Promise<PublicResponse> {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BlockedHostError(NOT_ALLOWED);
	const host = url.hostname.replace(/^\[|\]$/g, '');
	const pinned = await resolvePublicHost(host);
	// Called in place of DNS when connecting; for an IP literal it isn't called at all.
	const pinnedLookup: LookupFunction = (_name, options, callback) =>
		options.all ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family);

	const res = await new Promise<IncomingMessage>((resolve, reject) => {
		const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
		const req = send(
			{
				host,
				port: url.port || undefined,
				path: url.pathname + url.search,
				method: init.method ?? 'GET',
				headers: { 'user-agent': 'Mailyr/1.0', accept: '*/*', 'accept-encoding': 'gzip, br', ...init.headers },
				lookup: pinnedLookup,
				agent: false, // a connection of its own, never one pooled for another request
				signal: init.signal
			},
			resolve
		);
		req.on('error', reject);
		req.end(init.body);
	});
	// Errors reach whoever reads the body; without a listener, one after that would end the process.
	res.on('error', () => {});

	const encoding = res.headers['content-encoding']?.trim().toLowerCase();
	const decoder = encoding === 'gzip' || encoding === 'x-gzip' ? createGunzip() : encoding === 'br' ? createBrotliDecompress() : null;
	return {
		status: res.statusCode ?? 0,
		headers: res.headers,
		body: decoder ? pipeline(res, decoder, () => {}) : res
	};
}
