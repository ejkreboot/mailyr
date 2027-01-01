// Asks for the account holder's consent (ConsentDialog, rendered once by the finance layout) from anywhere.

interface ConsentRequest {
	/** The institution, when consent is for a connection that already exists. */
	institution: string | null;
	resolve(agreed: boolean): void;
}

export const consent = $state<{ request: ConsentRequest | null }>({ request: null });

/** Shows the terms. Resolves true once the account holder agrees, false if they close the dialog. */
export function askConsent(institution: string | null = null): Promise<boolean> {
	consent.request?.resolve(false);
	return new Promise((resolve) => (consent.request = { institution, resolve }));
}

export function answerConsent(agreed: boolean) {
	const request = consent.request;
	consent.request = null;
	request?.resolve(agreed);
}
