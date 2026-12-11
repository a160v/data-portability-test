import { error, isHttpError } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { summarizeArchive } from '#lib/server/portability/archive.js';
import { getJob } from '#lib/server/portability/jobs.js';
import { providerInfo } from '#lib/server/portability/registry.js';

export const load: PageServerLoad = async ({ params, locals }) => {
	const job = getJob(params.jobId, locals.sessionId);
	try {
		return { job, summary: await summarizeArchive(params.jobId, locals.sessionId) };
	} catch (e) {
		// tokensFor() throws 401 when a one-time grant's access token expired (no refresh token) and
		// 410 when the grant was revoked or reset. The archive was never downloaded, so there is
		// nothing to show: hand the error page what it needs to offer asking for consent again.
		if (isHttpError(e) && (e.status === 401 || e.status === 410)) {
			error(e.status, {
				message: e.body.message,
				reauth: {
					provider: job.provider,
					providerLabel: providerInfo(job.provider).label,
					groupId: job.groupId
				}
			});
		}
		throw e;
	}
};
