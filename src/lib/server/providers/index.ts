import type { AccountCredentials, MailProvider, ProviderContext } from './types.ts';
import { createGmailProvider } from './gmail.ts';
import { createImapProvider } from './imap.ts';

export function createProvider(credentials: AccountCredentials, ctx: ProviderContext): MailProvider {
	switch (credentials.kind) {
		case 'gmail':
			return createGmailProvider(credentials, ctx);
		case 'imap':
			return createImapProvider(credentials, ctx);
	}
}

export type * from './types.ts';
