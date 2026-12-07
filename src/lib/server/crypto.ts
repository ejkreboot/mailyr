// AES-256-GCM envelope for credentials at rest.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { MAILYR_ENCRYPTION_KEY } from '$app/env/private';

const key = () => Buffer.from(MAILYR_ENCRYPTION_KEY, 'base64');

export function encryptJson(value: unknown): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key(), iv);
	const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
	const tag = cipher.getAuthTag();
	return ['v1', iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join('.');
}

export function decryptJson<T>(payload: string): T {
	const [version, iv, tag, data] = payload.split('.');
	if (version !== 'v1') throw new Error('Unknown credential envelope');
	const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
	decipher.setAuthTag(Buffer.from(tag, 'base64'));
	const plain = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
	return JSON.parse(plain.toString('utf8')) as T;
}
