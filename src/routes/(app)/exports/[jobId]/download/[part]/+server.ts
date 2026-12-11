import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { downloadBytes } from '#lib/server/http.js';
import { freshUrls, getJob } from '#lib/server/portability/jobs.js';

/** Proxy one archive part: fetch a fresh signed URL server-side, stream bytes to the user. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const job = getJob(params.jobId, locals.sessionId);
	const urls = await freshUrls(job.id, locals.sessionId);
	const url = urls[Number(params.part)];
	if (!url) error(404, 'No such part');
	const bytes = await downloadBytes({ sessionId: locals.sessionId, provider: job.provider }, url);
	return new Response(bytes as BodyInit, {
		headers: {
			'content-type': 'application/zip',
			'content-disposition': `attachment; filename="${job.provider}-${job.groupId}-${Number(params.part) + 1}.zip"`
		}
	});
};
