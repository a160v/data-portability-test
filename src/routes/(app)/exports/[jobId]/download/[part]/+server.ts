import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { openDownload } from '#lib/server/http.js';
import { localArchivePart } from '#lib/server/portability/archive.js';
import { freshUrls, getJob } from '#lib/server/portability/jobs.js';

/**
 * One archive part as a ZIP the user can keep. Served from the copy this server already holds
 * when there is one (no call to Google, and it still works after a one-time access token has
 * expired); otherwise a fresh signed URL is fetched server-side and streamed through.
 * Either way the bytes are streamed, never buffered: a YouTube video export is gigabytes.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const job = getJob(params.jobId, locals.sessionId);
	const part = Number(params.part);
	const headers = {
		'content-type': 'application/zip',
		'content-disposition': `attachment; filename="${job.provider}-${job.groupId}-${part + 1}.zip"`
	};

	const local = localArchivePart(job.id, locals.sessionId, part);
	if (local)
		return new Response(Readable.toWeb(createReadStream(local.path)) as ReadableStream, {
			headers: { ...headers, 'content-length': String(local.bytes) }
		});

	const urls = await freshUrls(job.id, locals.sessionId);
	const url = urls[part];
	if (!url) error(404, 'No such part');
	const upstream = await openDownload({ sessionId: locals.sessionId, provider: job.provider }, url);
	return new Response(upstream.body, { headers });
};
