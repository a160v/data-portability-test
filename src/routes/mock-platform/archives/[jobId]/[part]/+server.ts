import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getMockJobForDownload,
	sessionOfMockGrant,
	verifySignedUrl
} from '#lib/server/mock-platform/platform.js';
import { buildArchive, partsFor } from '#lib/server/mock-platform/data.js';

/** Signed, expiring download URL: no bearer token needed, like a Cloud Storage signed URL. */
export const GET: RequestHandler = ({ params, url }) => {
	const part = Number(params.part);
	if (
		!verifySignedUrl(
			params.jobId,
			part,
			url.searchParams.get('expires'),
			url.searchParams.get('signature')
		)
	) {
		error(403, 'Signature invalid or URL expired. Fetch the job state again for fresh URLs.');
	}
	const job = getMockJobForDownload(params.jobId);
	if (!job || part >= partsFor(job.group_id)) error(404, 'Archive not found');
	const zip = buildArchive(
		job.group_id,
		part,
		{ start: job.start_time, end: job.end_time },
		sessionOfMockGrant(job.grant_id)
	);
	return new Response(zip as BodyInit, {
		headers: {
			'content-type': 'application/zip',
			'content-length': String(zip.length),
			'content-disposition': `attachment; filename="chirp-${job.group_id}-${part + 1}.zip"`
		}
	});
};
