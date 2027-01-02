// Deterministic sample ledger (two institutions, 24 months of one household) for the finance views.
// Used only in development, so the views work without linking a real bank.
import { dev } from '$app/env';
import type { Cookies } from '@sveltejs/kit';
import { addDays, addMonths, dayNumber, daysBetween, daysInMonth, monthOf, shiftMonth } from '#lib/finance/dates.ts';
import { merchantOf } from '#lib/finance/merchant.ts';
import type { FinanceAccount, FinanceItem, Property, Txn } from '#lib/finance/types.ts';

const DEMO_COOKIE = 'mailyr_finance_demo';

/** Sample data is a development aid: `/finance?demo=1` turns it on, `?demo=0` off. */
export function isDemo(cookies: Cookies): boolean {
	return dev && cookies.get(DEMO_COOKIE) === '1';
}

export function setDemo(cookies: Cookies, on: boolean) {
	if (!dev) return;
	if (on) cookies.set(DEMO_COOKIE, '1', { path: '/', httpOnly: true, sameSite: 'lax' });
	else cookies.delete(DEMO_COOKIE, { path: '/' });
}

type Acct = 'checking' | 'savings' | 'auto' | 'mortgage' | 'brokerage' | 'card';
type Channel = 'online' | 'in store' | 'other';

interface Payee {
	/** Clean merchant name; null leaves it to be derived from the raw description. */
	merchant: string | null;
	raw: string;
	/** Plaid detailed category. */
	pfc: string;
	site?: string | null;
	channel?: Channel;
}

const acctId = (a: Acct) => `demo-acct-${a}`;
const cents = (n: number) => Math.round(n * 100) / 100;

const PRIMARIES = [
	'INCOME', 'TRANSFER_IN', 'TRANSFER_OUT', 'LOAN_PAYMENTS', 'BANK_FEES', 'ENTERTAINMENT', 'FOOD_AND_DRINK',
	'GENERAL_MERCHANDISE', 'HOME_IMPROVEMENT', 'MEDICAL', 'PERSONAL_CARE', 'GENERAL_SERVICES',
	'GOVERNMENT_AND_NON_PROFIT', 'TRANSPORTATION', 'TRAVEL', 'RENT_AND_UTILITIES'
];

/** Shorthand for a payee. */
const p = (merchant: string | null, raw: string, pfc: string, site: string | null = null, channel: Channel = 'in store'): Payee => ({
	merchant,
	raw,
	pfc,
	site,
	channel
});

const GROCERIES = 'FOOD_AND_DRINK_GROCERIES';
const RESTAURANT = 'FOOD_AND_DRINK_RESTAURANT';
const COFFEE = 'FOOD_AND_DRINK_COFFEE';
const FAST_FOOD = 'FOOD_AND_DRINK_FAST_FOOD';
const MARKET = 'GENERAL_MERCHANDISE_ONLINE_MARKETPLACES';
const OTHER_SERVICES = 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES';
const TV = 'ENTERTAINMENT_TV_AND_MOVIES';
const MUSIC = 'ENTERTAINMENT_MUSIC_AND_AUDIO';

/** Everyday spending: `per` is visits per month [min, max], `amount` the dollar range. */
const POOLS: { per: [number, number]; amount: [number, number]; debit?: number; holiday?: boolean; payees: Payee[] }[] = [
	{
		per: [6, 9], amount: [35, 160], debit: 0.2,
		payees: [
			p('Trader Joe\'s', 'TRADER JOE S #552', GROCERIES, 'traderjoes.com'),
			p('Whole Foods', 'WHOLEFDS MKT 10236', GROCERIES, 'wholefoodsmarket.com'),
			p('Safeway', 'SAFEWAY #1490', GROCERIES, 'safeway.com'),
			p('Trader Joe\'s', 'TRADER JOE S #108', GROCERIES, 'traderjoes.com')
		]
	},
	{ per: [0, 2], amount: [110, 290], payees: [p('Costco', 'COSTCO WHSE #0143', GROCERIES, 'costco.com')] },
	{
		per: [5, 8], amount: [18, 85],
		payees: [
			p(null, 'TST* LA TAQUERIA MISSION', RESTAURANT),
			p(null, 'SQ *NOODLE HOUSE 88', RESTAURANT),
			p('Olive Garden', 'OLIVE GARDEN 00021873', RESTAURANT, 'olivegarden.com'),
			p(null, 'TST* THE COPPER SKILLET', RESTAURANT),
			p('DoorDash', 'DOORDASH*SWEETGREEN', RESTAURANT, 'doordash.com', 'online')
		]
	},
	{
		per: [4, 7], amount: [4, 14], debit: 0.15,
		payees: [
			p('Blue Bottle Coffee', 'SQ *BLUE BOTTLE COFFEE', COFFEE, 'bluebottlecoffee.com'),
			p('Starbucks', 'STARBUCKS STORE 05312', COFFEE, 'starbucks.com'),
			p(null, 'SQ *CORNER BEAN CAFE', COFFEE)
		]
	},
	{
		per: [2, 4], amount: [9, 24],
		payees: [
			p('Chipotle', 'CHIPOTLE 1822', FAST_FOOD, 'chipotle.com'),
			p('In-N-Out Burger', 'IN-N-OUT BURGER #212', FAST_FOOD, 'in-n-out.com')
		]
	},
	{
		per: [3, 4], amount: [38, 68], debit: 0.2,
		payees: [
			p('Shell', 'SHELL OIL 57444212003', 'TRANSPORTATION_GAS', 'shell.com'),
			p('Chevron', 'CHEVRON 0093442', 'TRANSPORTATION_GAS', 'chevron.com')
		]
	},
	{
		per: [1, 4], amount: [11, 36],
		payees: [
			p('Uber', 'UBER *TRIP HELP.UBER.COM', 'TRANSPORTATION_TAXIS_AND_RIDE_SHARES', 'uber.com', 'online'),
			p('Lyft', 'LYFT *RIDE SAT 9PM', 'TRANSPORTATION_TAXIS_AND_RIDE_SHARES', 'lyft.com', 'online')
		]
	},
	{ per: [2, 5], amount: [3, 18], payees: [p(null, 'CITY PARKING METERS', 'TRANSPORTATION_PARKING')] },
	// Small, frequent commute spending.
	{ per: [16, 22], amount: [2.5, 5.5], payees: [p('Metro Transit', 'METRO TRANSIT TAP FARE', 'TRANSPORTATION_PUBLIC_TRANSIT')] },
	{
		per: [5, 8], amount: [3, 11], debit: 0.2,
		payees: [p(null, 'SQ *DAILY BREAD BAKERY', FAST_FOOD), p(null, 'CANTEEN VENDING 40021', FAST_FOOD)]
	},
	{
		per: [1, 2], amount: [8, 55],
		payees: [
			p('CVS', 'CVS/PHARMACY #09417', 'MEDICAL_PHARMACIES_AND_SUPPLEMENTS', 'cvs.com'),
			p('Walgreens', 'WALGREENS #3021', 'MEDICAL_PHARMACIES_AND_SUPPLEMENTS', 'walgreens.com')
		]
	},
	{
		per: [4, 8], amount: [9, 115], holiday: true,
		payees: [
			p('Amazon', 'AMAZON MKTPL*RT4Y12AB3', MARKET, 'amazon.com', 'online'),
			p('Amazon', 'AMZN Mktp US*2H7KQ9ZL1', MARKET, 'amazon.com', 'online')
		]
	},
	{
		per: [0, 2], amount: [30, 160], holiday: true,
		payees: [
			p('Target', 'TARGET 00027417', 'GENERAL_MERCHANDISE_SUPERSTORES', 'target.com'),
			p('Uniqlo', 'UNIQLO USA 6311', 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES', 'uniqlo.com')
		]
	},
	{ per: [0, 1], amount: [14, 120], payees: [p('Ace Hardware', 'ACE HARDWARE #14482', 'HOME_IMPROVEMENT_HARDWARE', 'acehardware.com')] },
	{
		per: [0, 2], amount: [14, 75],
		payees: [
			p('AMC Theatres', 'AMC 1842 ONLINE', TV, 'amctheatres.com', 'online'),
			p('Steam', 'STEAMGAMES.COM 4259522', 'ENTERTAINMENT_VIDEO_GAMES', 'steampowered.com', 'online'),
			p(null, 'CITY SCIENCE MUSEUM', 'ENTERTAINMENT_SPORTING_EVENTS_AMUSEMENT_PARKS_AND_MUSEUMS')
		]
	}
];

/** Monthly subscriptions: day of month, price, the months-ago window they ran, and earlier prices. */
const MONTHLY: (Payee & { day: number; price: number; acct?: Acct; from?: number; until?: number; before?: [number, number] })[] = [
	// `before: [m, price]` — the price charged earlier than m months ago.
	{ ...p('Netflix', 'NETFLIX.COM', TV, 'netflix.com', 'online'), day: 8, price: 17.99, before: [7, 15.49] },
	{ ...p('Spotify', 'SPOTIFY USA 877-7781161', MUSIC, 'spotify.com', 'online'), day: 12, price: 11.99 },
	{ ...p('Disney+', 'DISNEYPLUS 888-9057888', TV, 'disneyplus.com', 'online'), day: 3, price: 13.99 },
	{ ...p('Hulu', 'HULU 877-8244858 CA', TV, 'hulu.com', 'online'), day: 16, price: 17.99 },
	{ ...p('Max', 'HELP.MAX.COM NY', TV, 'max.com', 'online'), day: 22, price: 16.99, from: 14 },
	{ ...p('Apple', 'APPLE.COM/BILL 866-712-7753 CA', OTHER_SERVICES, 'apple.com', 'online'), day: 5, price: 2.99 },
	{ ...p('Apple', 'APPLE.COM/BILL 866-712-7753 CA', OTHER_SERVICES, 'apple.com', 'online'), day: 19, price: 10.99 },
	{ ...p('Dropbox', 'DROPBOX*7Q2M5XKD', OTHER_SERVICES, 'dropbox.com', 'online'), day: 14, price: 11.99 },
	{ ...p('OpenAI', 'OPENAI *CHATGPT SUBSCR', OTHER_SERVICES, 'openai.com', 'online'), day: 24, price: 20, from: 16 },
	{ ...p('Audible', 'AUDIBLE*MS8RT2 AMZN.COM/BILL', MUSIC, 'audible.com', 'online'), day: 10, price: 14.95, until: 5 },
	{ ...p('LinkedIn', 'LINKEDIN PREM 855-6551 CA', OTHER_SERVICES, 'linkedin.com', 'online'), day: 17, price: 39.99, from: 3 },
	{ ...p('Backblaze', 'BACKBLAZE.COM BILLING', OTHER_SERVICES, 'backblaze.com', 'online'), day: 27, price: 9 },
	{ ...p('Planet Fitness', 'ACH PLANET FITNESS CLUB FEES', 'PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS', 'planetfitness.com', 'other'), day: 17, price: 24.99, acct: 'checking' }
];

export function demoLedger(today: string): { items: FinanceItem[]; accounts: FinanceAccount[]; transactions: Txn[] } {
	// mulberry32 with a fixed seed.
	let seed = 0x6d61696c;
	const rand = () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
	const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
	const money = (lo: number, hi: number) => cents(between(lo, hi));
	const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];

	const start = addMonths(today, -24);
	const thisMonth = monthOf(today);
	const rows: Omit<Txn, 'id'>[] = [];

	/** Records a transaction unless it falls outside the window. */
	const add = (date: string, acct: Acct, amount: number, payee: Payee) => {
		if (date < start || date > today) return;
		rows.push({
			account_id: acctId(acct),
			date,
			name: payee.raw,
			...merchantOf(payee.merchant, payee.raw),
			amount: cents(amount),
			currency: 'USD',
			pending: false,
			pfc_primary: PRIMARIES.find((x) => payee.pfc.startsWith(`${x}_`)) ?? null,
			pfc_detailed: payee.pfc,
			website: payee.site ?? null,
			channel: payee.channel ?? 'other'
		});
	};
	/** Day `d` of a month, clamped to its length. */
	const on = (month: string, d: number) => `${month}-${String(Math.max(1, Math.min(d, daysInMonth(month)))).padStart(2, '0')}`;
	/** A date some months and days before today. */
	const ago = (months: number, days = 0) => addDays(addMonths(today, -months), -days);

	const bank = (merchant: string | null, raw: string, pfc: string, site: string | null = null) => p(merchant, raw, pfc, site, 'other');

	// Month by month, oldest first; `back` is months before the current one.
	for (let back = 24; back >= 0; back--) {
		const month = shiftMonth(thisMonth, -back);
		const m = +month.slice(5);
		const holiday = m === 11 || m === 12 ? 1.35 : 1;
		const mood = between(0.82, 1.18);

		// Housing and fixed bills.
		add(on(month, 1), 'checking', back > 8 ? 2150 : 2250, bank('Oakview Apartments', 'ACH OAKVIEW APARTMENTS RENT', 'RENT_AND_UTILITIES_RENT'));
		const season = m <= 2 || m === 12 ? 1 : m >= 6 && m <= 8 ? 0.85 : 0.35;
		add(on(month, 9), 'checking', 62 + season * 105 + between(0, 22), bank('PG&E', 'PGANDE WEB ONLINE PAYMENT', 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY', 'pge.com'));
		add(on(month, 11), 'checking', 79.99, bank('Xfinity', 'COMCAST XFINITY INTERNET', 'RENT_AND_UTILITIES_INTERNET_AND_CABLE', 'xfinity.com'));
		add(on(month, 21), 'checking', 65, bank('Mint Mobile', 'MINT MOBILE WIRELESS', 'RENT_AND_UTILITIES_TELEPHONE', 'mintmobile.com'));
		if (m % 2 === 0) add(on(month, 13), 'checking', money(48, 86), bank('City Water', 'CITY WATER UTILITY BILL', 'RENT_AND_UTILITIES_WATER'));
		add(on(month, 6), 'checking', 18.42, bank('Lemonade', 'LEMONADE INSURANCE', 'GENERAL_SERVICES_INSURANCE', 'lemonade.com'));
		add(on(month, 15), 'checking', 128, bank('Geico', 'GEICO AUTO PREM COLL', 'GENERAL_SERVICES_INSURANCE', 'geico.com'));
		add(on(month, 4), 'checking', 389.12, bank('Meridian Auto Finance', 'MERIDIAN AUTO LOAN PMT 7781', 'LOAN_PAYMENTS_CAR_PAYMENT'));

		// Savings and investing.
		add(on(month, 2), 'checking', 500, bank('Meridian Bank', 'ONLINE TRANSFER TO SAV 9032', 'TRANSFER_OUT_SAVINGS'));
		add(on(month, 2), 'savings', -500, bank('Meridian Bank', 'ONLINE TRANSFER FROM CHK 4417', 'TRANSFER_IN_SAVINGS'));
		add(on(month, 3), 'checking', 300, bank('Meridian Invest', 'TRANSFER TO BROKERAGE 2206', 'TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS'));
		add(on(month, daysInMonth(month)), 'savings', -money(58, 71), bank('Meridian Bank', 'INTEREST PAYMENT', 'INCOME_INTEREST_EARNED'));

		// Subscriptions.
		for (const s of MONTHLY) {
			if (back > (s.from ?? 24) || back < (s.until ?? 0)) continue;
			const price = s.before && back > s.before[0] ? s.before[1] : s.price;
			add(on(month, s.day + int(-1, 1)), s.acct ?? 'card', price, s);
		}
		if (m === 6) add(on(month, 17), 'checking', 49, bank('Planet Fitness', 'ACH PLANET FITNESS ANNUAL FEE', 'PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS', 'planetfitness.com'));

		// Everyday spending. The current month is generated whole and clipped at today.
		for (const pool of POOLS) {
			const count = Math.round(int(pool.per[0], pool.per[1]) * (pool.holiday ? holiday : 1));
			for (let i = 0; i < count; i++) {
				const acct: Acct = rand() < (pool.debit ?? 0) ? 'checking' : 'card';
				const amount = between(pool.amount[0], pool.amount[1]) * mood * (pool.holiday ? holiday : 1);
				add(on(month, int(1, daysInMonth(month))), acct, amount, pick(pool.payees));
			}
		}

		// Weekend entertainment and the odd refund.
		if (rand() < 0.5) add(on(month, int(1, 28)), 'card', money(45, 140), p('Ticketmaster', 'TICKETMASTER *EVENT', 'ENTERTAINMENT_SPORTING_EVENTS_AMUSEMENT_PARKS_AND_MUSEUMS', 'ticketmaster.com', 'online'));
		if (rand() < 0.3) add(on(month, int(1, 28)), 'card', -money(12, 70), p('Amazon', 'AMAZON MKTPL REFUND', MARKET, 'amazon.com', 'online'));
	}

	// Salary every other Friday-like fortnight, with a raise about ten months ago.
	const firstPay = addDays(today, -((dayNumber(today) - dayNumber('2024-01-05')) % 14));
	const raise = ago(10);
	for (let d = firstPay; d >= start; d = addDays(d, -14)) {
		add(d, 'checking', d >= raise ? -3150 : -2985.4, bank('Acme Robotics', 'ACME ROBOTICS PAYROLL', 'INCOME_SALARY'));
	}

	// The New York Times, every four weeks: intro rate for the first year.
	const nyt = p('The New York Times', 'NYTIMES*NYTIMES NY', 'GENERAL_MERCHANDISE_BOOKSTORES_AND_NEWSSTANDS', 'nytimes.com', 'online');
	const rateChange = addMonths(start, 12);
	for (let d = addDays(today, -9); d >= start; d = addDays(d, -28)) add(d, 'card', d < rateChange ? 4 : 25, nyt);

	// Annual subscriptions: [months ago, extra days] for each charge.
	const annual: [Payee, number, [number, number][]][] = [
		[p('Adobe', 'ADOBE *CREATIVE CLOUD', OTHER_SERVICES, 'adobe.com', 'online'), 659.88, [[23, 12], [11, 12]]],
		[p('Amazon Prime', 'AMAZON PRIME*2K4LM0PQ3', MARKET, 'amazon.com', 'online'), 139, [[19, 4], [7, 4]]],
		[p('Calm', 'CALM.COM 415-2364387', OTHER_SERVICES, 'calm.com', 'online'), 69.99, [[14, 2], [2, 2]]]
	];
	for (const [payee, price, dates] of annual) for (const [months, days] of dates) add(ago(months, days), 'card', price, payee);

	// Personal care and health on a slower rhythm.
	const salon = p(null, 'SQ *SHEAR STUDIO SALON', 'PERSONAL_CARE_HAIR_AND_BEAUTY');
	for (let d = addDays(today, -20); d >= start; d = addDays(d, -int(39, 45))) add(d, 'card', money(38, 62), salon);
	const dentist = p('Bayside Dental', 'BAYSIDE DENTAL GROUP', 'MEDICAL_DENTAL_CARE');
	const doctor = p('One Medical', 'ONE MEDICAL GROUP', 'MEDICAL_PRIMARY_CARE', 'onemedical.com');
	for (const months of [20, 13, 7, 1]) add(ago(months, int(0, 20)), 'card', money(90, 240), dentist);
	for (const months of [18, 6]) add(ago(months, int(0, 20)), 'card', money(40, 130), doctor);

	// Donations, ATM fees, and large one-off purchases.
	const giving = p('Feeding America', 'FEEDING AMERICA DONATION', 'GOVERNMENT_AND_NON_PROFIT_DONATIONS', 'feedingamerica.org', 'online');
	for (const months of [22, 17, 12, 8, 4, 0]) add(ago(months, 3), 'card', pick([25, 50, 75, 100]), giving);
	const atm = bank(null, 'ATM FEE NON-MERIDIAN TERMINAL', 'BANK_FEES_ATM_FEES');
	for (const months of [21, 9, 2]) add(ago(months, int(0, 20)), 'checking', 3.5, atm);
	const bestBuy = p('Best Buy', 'BESTBUY.COM 806399', 'GENERAL_MERCHANDISE_ELECTRONICS', 'bestbuy.com', 'online');
	add(ago(16, 8), 'card', 1249.99, bestBuy);
	add(ago(4, 11), 'card', 429.99, bestBuy);
	add(ago(9, 6), 'card', 486.5, p('Nordstrom', 'NORDSTROM #0427', 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES', 'nordstrom.com'));
	add(ago(4, 5), 'card', -89.5, p('Nordstrom', 'NORDSTROM #0427 RETURN', 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES', 'nordstrom.com'));

	// One-off income.
	add(ago(21, 6), 'checking', -1184, bank('IRS', 'IRS TREAS 310 TAX REF', 'INCOME_OTHER', 'irs.gov'));
	add(ago(9, 6), 'checking', -1342, bank('IRS', 'IRS TREAS 310 TAX REF', 'INCOME_OTHER', 'irs.gov'));
	add(ago(5, 2), 'checking', -240, bank('Venmo', 'VENMO CASHOUT', 'TRANSFER_IN_ACCOUNT_TRANSFER', 'venmo.com'));

	// Trips: flight booked ahead, then a few days away.
	const trips: [number, string, string][] = [
		[18, 'HOTEL MARISOL SAN DIEGO', 'Alaska Airlines'],
		[10, 'THE LINDEN HOTEL PORTLAND', 'United Airlines'],
		[3, 'HARBORVIEW INN SEATTLE', 'Delta Air Lines']
	];
	for (const [months, hotel, airline] of trips) {
		const leave = ago(months, 6);
		add(leave, 'card', money(310, 520), p(airline, `${airline.toUpperCase()} 0062341`, 'TRAVEL_FLIGHTS', null, 'online'));
		add(addDays(leave, 3), 'card', money(520, 840), p(null, hotel, 'TRAVEL_LODGING'));
		add(addDays(leave, 3), 'card', money(150, 260), p('Enterprise', 'ENTERPRISE RENT-A-CAR', 'TRAVEL_RENTAL_CARS', 'enterprise.com'));
		for (let day = 0; day < 4; day++) add(addDays(leave, day), 'card', money(22, 90), p(null, 'TST* BOARDWALK GRILL', RESTAURANT));
	}

	// Each month the card is paid off with roughly the previous month's charges.
	const charged = new Map<string, number>();
	for (const t of rows) {
		if (t.account_id === acctId('card')) charged.set(monthOf(t.date), (charged.get(monthOf(t.date)) ?? 0) + t.amount);
	}
	for (let back = 23; back >= 0; back--) {
		const month = shiftMonth(thisMonth, -back);
		const owed = cents(charged.get(shiftMonth(month, -1)) ?? 0);
		if (owed <= 0) continue;
		const date = on(month, 25);
		add(date, 'checking', owed, bank('Northstar Card', 'NORTHSTAR CARD AUTOPAY', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'));
		add(date, 'card', -owed, bank('Northstar Card', 'PAYMENT THANK YOU - AUTOPAY', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'));
	}

	// A few card purchases from the last three days are still pending.
	const pending = (date: string, amount: number, payee: Payee) => {
		add(date, 'card', amount, payee);
		rows[rows.length - 1].pending = true;
	};
	pending(today, money(5, 12), p('Blue Bottle Coffee', 'SQ *BLUE BOTTLE COFFEE', COFFEE, 'bluebottlecoffee.com'));
	pending(addDays(today, -1), money(30, 90), p('Trader Joe\'s', 'TRADER JOE S #552', GROCERIES, 'traderjoes.com'));
	// Up to two more recent food or transport charges (subscriptions post without lingering).
	rows
		.filter((t) => !t.pending && t.account_id === acctId('card') && t.amount > 0 && daysBetween(t.date, today) < 3)
		.filter((t) => t.pfc_primary === 'FOOD_AND_DRINK' || t.pfc_primary === 'TRANSPORTATION')
		.slice(0, 2)
		.forEach((t) => (t.pending = true));

	// Ids run oldest to newest; rows are returned newest first.
	rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
	const transactions: Txn[] = rows.map((t, i) => ({ id: `demo-txn-${String(i + 1).padStart(6, '0')}`, ...t })).reverse();

	const item = (n: number, name: string): FinanceItem => ({
		id: `demo-item-${n}`,
		institution_id: `demo-ins-${n}`,
		institution_name: name,
		original_name: name,
		status: 'ok',
		error: null,
		history_status: 'complete',
		needs_accounts: false,
		needs_consent: false,
		last_synced_at: `${today}T12:00:00Z`,
		created_at: `${start}T12:00:00Z`
	});

	/** Card balance: what has been charged and not yet covered by a payment. */
	const lastPaid = transactions.find((t) => t.account_id === acctId('card') && t.merchant === 'Northstar Card')?.date ?? start;
	const paidMonthStart = `${monthOf(lastPaid)}-01`;
	const owed = cents(
		transactions
			.filter((t) => t.account_id === acctId('card') && t.merchant !== 'Northstar Card' && t.date >= paidMonthStart)
			.reduce((sum, t) => sum + t.amount, 0)
	);

	const account = (
		key: Acct,
		itemNo: number,
		name: string,
		mask: string,
		type: string,
		subtype: string,
		current: number,
		limit: number | null = null
	): FinanceAccount => ({
		id: acctId(key),
		item_id: `demo-item-${itemNo}`,
		name,
		original_name: name,
		mask,
		type,
		subtype,
		current_balance: current,
		credit_limit: limit,
		currency: 'USD',
		hidden: false,
		property_id: null
	});

	return {
		items: [item(1, 'Meridian Bank'), item(2, 'Northstar Card')],
		accounts: [
			account('checking', 1, 'Everyday Checking', '4417', 'depository', 'checking', 4286.17),
			account('savings', 1, 'High-Yield Savings', '9032', 'depository', 'savings', 21764.52),
			account('auto', 1, 'Auto Loan', '7781', 'loan', 'auto', 11897.34),
			account('mortgage', 1, 'Mortgage', '3350', 'loan', 'mortgage', 184250.6),
			account('brokerage', 1, 'Brokerage', '2206', 'investment', 'brokerage', 48312.88),
			account('card', 2, 'Northstar Rewards', '5512', 'credit', 'credit card', owed, 12000)
		],
		transactions
	};
}

/** A property to go with the sample ledger's mortgage. */
export function demoProperty(today: string): { property: Property; loanId: string } {
	const id = 'demo-property-1';
	const value = (n: number, back: number, amount: number, source: 'purchase' | 'appraisal') => ({
		id: `demo-value-${n}`, property_id: id, date: addDays(today, -back), amount, source, range_low: null, range_high: null
	});
	return {
		property: {
			id,
			name: 'Lake Cabin',
			address: '12 Sample Shore Rd, Springfield, IL 62701',
			currency: 'USD',
			hidden: false,
			auto_estimate: false,
			estimate_checked_at: null,
			estimate_error: null,
			values: [value(1, 420, 262000, 'purchase'), value(2, 45, 281000, 'appraisal')]
		},
		loanId: acctId('mortgage')
	};
}
