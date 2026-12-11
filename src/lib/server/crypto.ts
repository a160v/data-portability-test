import {
	createCipheriv,
	createDecipheriv,
	createHash,
	createHmac,
	randomBytes,
	timingSafeEqual
} from 'node:crypto';
import { env } from './env';

const key = () => createHash('sha256').update(env.sessionSecret).digest();

export const randomId = (bytes = 16) => randomBytes(bytes).toString('base64url');

/** AES-256-GCM. Output: base64url(iv | tag | ciphertext). Used for OAuth tokens at rest. */
export function encrypt(plain: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key(), iv);
	const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url');
}

export function decrypt(blob: string): string {
	const buf = Buffer.from(blob, 'base64url');
	const decipher = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
	decipher.setAuthTag(buf.subarray(12, 28));
	return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

export function sign(value: string): string {
	return createHmac('sha256', key()).update(value).digest('base64url');
}

export function verify(value: string, signature: string): boolean {
	const expected = Buffer.from(sign(value));
	const given = Buffer.from(signature);
	return expected.length === given.length && timingSafeEqual(expected, given);
}

/** PKCE (RFC 7636) S256 pair. */
export function pkcePair() {
	const verifier = randomId(48);
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	return { verifier, challenge };
}

export function s256(verifier: string) {
	return createHash('sha256').update(verifier).digest('base64url');
}
