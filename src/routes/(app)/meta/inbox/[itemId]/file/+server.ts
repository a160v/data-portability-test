import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isImageMime, readItemFile } from '#lib/server/meta/store.js';

/**
 * A file Meta sent, for the inbox page. Content from Meta's users is untrusted: pictures of a known
 * safe type are shown inline, anything else is only ever offered as a download.
 */
export const GET: RequestHandler = ({ params, locals, url }) => {
	const file = readItemFile(locals.sessionId, params.itemId);
	if (!file) error(404, 'No such file in your inbox');

	const inline = isImageMime(file.mime) && url.searchParams.get('download') !== '1';
	return new Response(file.bytes as BodyInit, {
		headers: {
			'content-type': inline ? file.mime : 'application/octet-stream',
			'content-disposition': inline
				? 'inline'
				: `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
			'x-content-type-options': 'nosniff',
			'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
			'cache-control': 'private, max-age=300'
		}
	});
};
