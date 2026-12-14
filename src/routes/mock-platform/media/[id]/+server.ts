import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readImage } from '#lib/server/chirp/store.js';

/**
 * A picture the user brought to Chirp. It came out of someone else's archive, so it is untrusted:
 * only PNG/JPEG/GIF/WebP are ever stored (checked by content, never SVG), it is served with a
 * sandboxing CSP, and only to the session that owns it.
 */
export const GET: RequestHandler = ({ params, locals }) => {
	const img = readImage(locals.sessionId, params.id);
	if (!img) error(404, 'No such picture');
	return new Response(img.bytes as BodyInit, {
		headers: {
			'content-type': img.mime,
			'x-content-type-options': 'nosniff',
			'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
			'cache-control': 'private, max-age=300'
		}
	});
};
