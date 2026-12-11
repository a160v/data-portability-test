import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readArchiveImage } from '#lib/server/portability/archive.js';

/** A picture from inside a downloaded archive, for the explorer's <img> tags. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const file = await readArchiveImage(params.jobId, locals.sessionId, params.path);
	if (!file) error(404, 'No such picture in this archive');
	return new Response(file.bytes as BodyInit, {
		headers: {
			'content-type': file.type,
			'x-content-type-options': 'nosniff',
			// Untrusted content: even if someone opens this URL directly, no script may run.
			'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
			'cache-control': 'private, max-age=300'
		}
	});
};
