// RentCast: an automated estimate of what a property would sell for. Plain fetch, one endpoint.
import { RENTCAST_KEY } from '$app/env/private';

export const rentcastEnabled = () => Boolean(RENTCAST_KEY);

/** The message is written for the user. */
export class RentcastError extends Error {}

const MESSAGES: Record<number, string> = {
	400: 'RentCast could not read the address. Use street, city, state and ZIP.',
	401: 'RentCast refused the API key.',
	403: 'RentCast refused the request: check the plan and billing in its dashboard.',
	404: 'RentCast has no estimate for this address.',
	429: 'RentCast is receiving too many requests. Try again later.'
};

export interface RentcastEstimate {
	amount: number;
	low: number | null;
	high: number | null;
}

/** Each successful call counts against the plan's monthly requests. */
export async function estimateValue(address: string): Promise<RentcastEstimate> {
	if (!RENTCAST_KEY) throw new RentcastError('Set RENTCAST_KEY to get estimates from RentCast.');
	let res: Response;
	let data: { price?: unknown; priceRangeLow?: unknown; priceRangeHigh?: unknown };
	try {
		res = await fetch(`https://api.rentcast.io/v1/avm/value?${new URLSearchParams({ address, compCount: '15' })}`, {
			headers: { 'X-Api-Key': RENTCAST_KEY, accept: 'application/json' },
			signal: AbortSignal.timeout(30_000)
		});
		data = (await res.json().catch(() => null)) ?? {};
	} catch {
		throw new RentcastError('RentCast could not be reached.');
	}
	if (!res.ok) throw new RentcastError(MESSAGES[res.status] ?? `RentCast request failed (${res.status}).`);
	const number = (v: unknown) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : null);
	const amount = number(data.price);
	if (!amount) throw new RentcastError(MESSAGES[404]);
	return { amount, low: number(data.priceRangeLow), high: number(data.priceRangeHigh) };
}
