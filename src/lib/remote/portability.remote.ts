import { error } from '@sveltejs/kit';
import { command, getRequestEvent, query } from '$app/server';
import { sql } from '#lib/server/db.js';
import { ProviderHttpError } from '#lib/server/http.js';
import { getGrant, listGrants } from '#lib/server/portability/grants.js';
import {
	cancelJob,
	getJob,
	initiateExports,
	listJobs,
	pollJob,
	resetGrant,
	retryJob
} from '#lib/server/portability/jobs.js';
import { deleteSessionData } from '#lib/server/portability/archive.js';
import { providerInfo } from '#lib/server/portability/registry.js';

const sid = () => getRequestEvent().locals.sessionId;

/** Surface provider API errors (e.g. 429 RESOURCE_EXHAUSTED) to the UI instead of a generic 500. */
async function surface<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof ProviderHttpError)
			error(
				e.status >= 400 && e.status < 600 ? e.status : 502,
				`${e.reason ?? 'Provider error'}: ${e.message}`
			);
		throw e;
	}
}
const str = (v: unknown, name: string) => {
	if (typeof v !== 'string' || !v) error(400, `${name} required`);
	return v;
};

// ---------- queries ----------

export const getJobs = query(() => listJobs(sid()));

export const getJobDetail = query('unchecked', (id: string) => getJob(str(id, 'id'), sid()));

export const getGrants = query(() =>
	listGrants(sid()).map((g) => {
		const p = providerInfo(g.provider);
		return {
			...g,
			providerLabel: p.label,
			renewalUrl: p.renewalUrl,
			manageConsentUrl: p.manageConsentUrl
		};
	})
);

export const getGrantDetail = query('unchecked', (id: string) => {
	const g = getGrant(str(id, 'id'), sid());
	const p = providerInfo(g.provider);
	const label = (gid: string) => p.resourceGroups.find((r) => r.id === gid)?.label ?? gid;
	return {
		...g,
		providerLabel: p.label,
		renewalUrl: p.renewalUrl,
		groupLabels: Object.fromEntries(
			[...g.requested, ...g.oneTime, ...g.timeBased].map((x) => [x, label(x)])
		),
		jobs: listJobs(sid()).filter((j) => j.grantId === g.id)
	};
});

export const getHttpLog = query(() =>
	sql.all<{
		id: number;
		at: number;
		provider: string;
		method: string;
		url: string;
		status: number | null;
		ms: number;
		request: string | null;
		response: string | null;
		direction: 'in' | 'out';
	}>(
		'SELECT id, at, provider, method, url, status, ms, request, response, direction FROM http_log WHERE session_id = ? ORDER BY id DESC LIMIT 200',
		sid()
	)
);

// ---------- commands ----------

export const startExports = command(
	'unchecked',
	async (arg: { grantId: string; groups?: string[] }) => {
		const results = await initiateExports(sid(), str(arg?.grantId, 'grantId'), arg.groups);
		void getJobs().refresh();
		void getGrantDetail(arg.grantId).refresh();
		return results;
	}
);

export const refreshJob = command('unchecked', async (id: string) => {
	const job = await pollJob(getJob(str(id, 'id'), sid()), sid());
	void getJobs().refresh();
	return job;
});

export const retry = command('unchecked', async (id: string) => {
	const newId = await surface(() => retryJob(str(id, 'id'), sid()));
	void getJobs().refresh();
	return newId;
});

export const cancel = command('unchecked', async (id: string) => {
	await surface(() => cancelJob(str(id, 'id'), sid()));
	void getJobs().refresh();
});

export const resetAuthorization = command('unchecked', async (grantId: string) => {
	const result = await surface(() => resetGrant(str(grantId, 'grantId'), sid()));
	void getGrants().refresh();
	return result;
});

export const deleteEverything = command(() => {
	deleteSessionData(sid());
	void getGrants().refresh();
	void getJobs().refresh();
});
