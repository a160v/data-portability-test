import type { Cookies } from '@sveltejs/kit';
import { randomId, sign, verify } from './crypto';
import { sql } from './db';

const COOKIE = 'dp_session';

/**
 * Anonymous workshop session. The DPAPI token is opaque (the app never learns which
 * Google account consented), so a session is the only "identity" this app has.
 */
export function resolveSession(cookies: Cookies, secure: boolean): string {
	const raw = cookies.get(COOKIE);
	if (raw) {
		const [id, sig] = raw.split('.');
		if (id && sig && verify(id, sig) && sql.get('SELECT id FROM sessions WHERE id = ?', id))
			return id;
	}
	const id = randomId();
	sql.run('INSERT INTO sessions (id, created_at) VALUES (?, ?)', id, Date.now());
	cookies.set(COOKIE, `${id}.${sign(id)}`, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		maxAge: 60 * 60 * 24 * 30
	});
	return id;
}
