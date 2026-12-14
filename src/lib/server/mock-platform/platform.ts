/**
 * Server side of the fictional "Chirp" platform: what a platform must implement to offer
 * DMA-style continuous portability. Mirrors the Google Data Portability API contract:
 *
 *   POST /v1/accessType:check
 *   POST /v1/portabilityArchive:initiate
 *   GET  /v1/archiveJobs/{id}/portabilityArchiveState
 *   POST /v1/archiveJobs/{id}:retry
 *   POST /v1/archiveJobs/{id}:cancel
 *   POST /v1/authorization:reset
 */
import { json } from '@sveltejs/kit';
import { randomId, s256, sign, verify } from '../crypto';
import { sql } from '../db';
import { env } from '../env';
import { MOCK_ACCESS_TOKEN_TTL_S, MOCK_CLIENT_ID, MOCK_CLIENT_SECRET, MOCK_GROUPS } from './config';
import { partsFor } from './data';

const SIGNED_URL_TTL_MS = 6 * 3600_000; // same as Google
const MAX_RETRIES = 3;

interface MockGrant {
	id: string;
	access_type: 'one-time' | 'time-based';
	groups_json: string;
	created_at: number;
	expires_at: number;
	revoked_at: number | null;
}

interface MockJob {
	id: string;
	grant_id: string;
	group_id: string;
	start_time: string | null;
	end_time: string | null;
	export_time: string;
	ready_at: number;
	state: 'IN_PROGRESS' | 'COMPLETE' | 'FAILED' | 'CANCELLED';
	attempt: number;
	created_at: number;
}

/** Google-style error envelope. */
export function apiError(
	code: number,
	status: string,
	message: string,
	details: Record<string, unknown>[] = []
) {
	return json({ error: { code, status, message, details } }, { status: code });
}

// ---------------- OAuth ----------------

export function createAuthorization(opts: {
	groups: string[];
	accessType: 'one-time' | 'time-based';
	days: number;
	redirectUri: string;
	challenge: string | null;
	/** Whose Chirp content this grant lets the third party export. */
	sessionId: string;
}) {
	const grantId = randomId(9);
	const now = Date.now();
	sql.run(
		'INSERT INTO mock_grants (id, access_type, groups_json, created_at, expires_at, session_id) VALUES (?,?,?,?,?,?)',
		grantId,
		opts.accessType,
		JSON.stringify(opts.groups),
		now,
		now + (opts.accessType === 'one-time' ? 14 : opts.days) * 864e5,
		opts.sessionId
	);
	const code = randomId();
	sql.run(
		'INSERT INTO mock_codes (code, grant_id, challenge, redirect_uri, expires_at) VALUES (?,?,?,?,?)',
		code,
		grantId,
		opts.challenge,
		opts.redirectUri,
		now + 60_000
	);
	return code;
}

function issueTokens(grant: MockGrant, includeRefresh: boolean) {
	const access = randomId(24);
	sql.run(
		'INSERT INTO mock_tokens (token, kind, grant_id, expires_at) VALUES (?,?,?,?)',
		access,
		'access',
		grant.id,
		Date.now() + MOCK_ACCESS_TOKEN_TTL_S * 1000
	);
	const body: Record<string, unknown> = {
		access_token: access,
		token_type: 'Bearer',
		expires_in: MOCK_ACCESS_TOKEN_TTL_S,
		scope: (JSON.parse(grant.groups_json) as string[])
			.map((g) => `chirp.portability.${g}`)
			.join(' ')
	};
	// Like Google: only time-based grants get a long-lived refresh token.
	if (includeRefresh && grant.access_type === 'time-based') {
		const refresh = randomId(24);
		sql.run(
			'INSERT INTO mock_tokens (token, kind, grant_id, expires_at) VALUES (?,?,?,?)',
			refresh,
			'refresh',
			grant.id,
			grant.expires_at
		);
		body.refresh_token = refresh;
		body.refresh_token_expires_in = Math.round((grant.expires_at - Date.now()) / 1000);
	}
	return body;
}

export function tokenEndpoint(form: URLSearchParams) {
	if (
		form.get('client_id') !== MOCK_CLIENT_ID ||
		form.get('client_secret') !== MOCK_CLIENT_SECRET
	) {
		return json({ error: 'invalid_client' }, { status: 401 });
	}
	const type = form.get('grant_type');
	if (type === 'authorization_code') {
		const code = sql.get<{
			grant_id: string;
			challenge: string | null;
			redirect_uri: string;
			expires_at: number;
		}>('SELECT * FROM mock_codes WHERE code = ?', form.get('code') ?? '');
		sql.run('DELETE FROM mock_codes WHERE code = ?', form.get('code') ?? '');
		if (!code || code.expires_at < Date.now())
			return json(
				{ error: 'invalid_grant', error_description: 'Code expired or already used' },
				{ status: 400 }
			);
		if (code.redirect_uri !== form.get('redirect_uri'))
			return json(
				{ error: 'invalid_grant', error_description: 'redirect_uri mismatch' },
				{ status: 400 }
			);
		if (code.challenge && s256(form.get('code_verifier') ?? '') !== code.challenge)
			return json(
				{ error: 'invalid_grant', error_description: 'PKCE verification failed' },
				{ status: 400 }
			);
		const grant = sql.get<MockGrant>('SELECT * FROM mock_grants WHERE id = ?', code.grant_id)!;
		return json(issueTokens(grant, true));
	}
	if (type === 'refresh_token') {
		const t = sql.get<{ grant_id: string; expires_at: number }>(
			"SELECT * FROM mock_tokens WHERE token = ? AND kind = 'refresh'",
			form.get('refresh_token') ?? ''
		);
		const grant = t && sql.get<MockGrant>('SELECT * FROM mock_grants WHERE id = ?', t.grant_id);
		if (!t || !grant || grant.revoked_at || t.expires_at < Date.now())
			return json(
				{ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' },
				{ status: 400 }
			);
		return json(issueTokens(grant, false));
	}
	return json({ error: 'unsupported_grant_type' }, { status: 400 });
}

// ---------------- API ----------------

function authenticate(request: Request): MockGrant | Response {
	const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
	const t =
		token &&
		sql.get<{ grant_id: string; expires_at: number }>(
			"SELECT * FROM mock_tokens WHERE token = ? AND kind = 'access'",
			token
		);
	if (!t || t.expires_at < Date.now())
		return apiError(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.');
	const grant = sql.get<MockGrant>('SELECT * FROM mock_grants WHERE id = ?', t.grant_id);
	if (!grant || grant.revoked_at)
		return apiError(401, 'UNAUTHENTICATED', 'Grant has been revoked.');
	return grant;
}

function signedUrl(jobId: string, part: number) {
	const expires = Date.now() + SIGNED_URL_TTL_MS;
	const payload = `${jobId}:${part}:${expires}`;
	return `${env.baseUrl}/mock-platform/archives/${jobId}/${part}?expires=${expires}&signature=${sign(payload)}`;
}

export function verifySignedUrl(
	jobId: string,
	part: number,
	expires: string | null,
	signature: string | null
) {
	if (!expires || !signature || Number(expires) < Date.now()) return false;
	return verify(`${jobId}:${part}:${expires}`, signature);
}

/** Advance simulated job state on read: jobs "finish" after MOCK_JOB_SECONDS. */
function advance(job: MockJob): MockJob {
	if (job.state === 'IN_PROGRESS' && Date.now() >= job.ready_at) {
		const fails = job.group_id === 'diagnostics.flaky' && job.attempt === 0;
		job.state = fails ? 'FAILED' : 'COMPLETE';
		sql.run('UPDATE mock_jobs SET state = ? WHERE id = ?', job.state, job.id);
	}
	return job;
}

function stateBody(job: MockJob) {
	return {
		name: `archiveJobs/${job.id}/portabilityArchiveState`,
		state: job.state,
		urls:
			job.state === 'COMPLETE'
				? Array.from({ length: partsFor(job.group_id) }, (_, i) => signedUrl(job.id, i))
				: [],
		startTime: job.start_time ?? undefined,
		exportTime: job.export_time
	};
}

function createJob(
	grant: MockGrant,
	group: string,
	start: string | null,
	end: string | null,
	attempt = 0
) {
	const id = randomId(12);
	const now = Date.now();
	sql.run(
		'INSERT INTO mock_jobs (id, grant_id, group_id, start_time, end_time, export_time, ready_at, state, attempt, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
		id,
		grant.id,
		group,
		start,
		end,
		end ?? new Date(now).toISOString(),
		now + env.mock.jobSeconds * 1000,
		'IN_PROGRESS',
		attempt,
		now
	);
	return id;
}

export async function handleApi(request: Request, path: string): Promise<Response> {
	const auth = authenticate(request);
	if (auth instanceof Response) return auth;
	const grant = auth;
	const groups = JSON.parse(grant.groups_json) as string[];
	const method = request.method;
	const body = (method === 'POST' ? await request.json().catch(() => ({})) : {}) as {
		resources?: string[];
		startTime?: string;
		endTime?: string;
	};

	// POST accessType:check
	if (method === 'POST' && path === 'accessType:check') {
		return json(
			grant.access_type === 'time-based'
				? { oneTimeResources: [], timeBasedResources: groups }
				: { oneTimeResources: groups, timeBasedResources: [] }
		);
	}

	// POST portabilityArchive:initiate
	if (method === 'POST' && path === 'portabilityArchive:initiate') {
		const resources: string[] = body.resources ?? [];
		if (!resources.length) return apiError(400, 'INVALID_ARGUMENT', 'resources must not be empty');
		const unknown = resources.filter((r) => !MOCK_GROUPS.some((g) => g.id === r));
		if (unknown.length)
			return apiError(400, 'INVALID_ARGUMENT', `Unknown resources: ${unknown.join(', ')}`);
		const notGranted = resources.filter((r) => !groups.includes(r));
		if (notGranted.length)
			return apiError(403, 'PERMISSION_DENIED', `Missing scopes for: ${notGranted.join(', ')}`);
		if (
			(body.startTime || body.endTime) &&
			resources.some((r) => !MOCK_GROUPS.find((g) => g.id === r)?.supportsTimeFilter)
		)
			return apiError(
				400,
				'INVALID_ARGUMENT',
				'The requested resources do not support time filters.'
			);

		const now = Date.now();
		for (const r of resources) {
			const last = sql.get<{ last_export_at: number }>(
				'SELECT last_export_at FROM mock_exports WHERE grant_id = ? AND group_id = ?',
				grant.id,
				r
			);
			if (last && grant.access_type === 'one-time')
				return apiError(
					429,
					'RESOURCE_EXHAUSTED',
					`One-time access for ${r} was already used. Reset authorization and ask for consent again.`,
					[{ reason: 'RESOURCE_EXHAUSTED_ONE_TIME', metadata: { resource: r } }]
				);
			const nextAllowed = last ? last.last_export_at + env.mock.cooldownSeconds * 1000 : 0;
			if (last && nextAllowed > now)
				return apiError(
					429,
					'RESOURCE_EXHAUSTED',
					`Time-based access allows one export per period for ${r}.`,
					[
						{
							reason: 'RESOURCE_EXHAUSTED_TIME_BASED',
							metadata: { resource: r, nextAllowedExport: new Date(nextAllowed).toISOString() }
						}
					]
				);
		}
		for (const r of resources)
			sql.run(
				'INSERT OR REPLACE INTO mock_exports (grant_id, group_id, last_export_at) VALUES (?,?,?)',
				grant.id,
				r,
				now
			);
		// One job per call; if several resources were sent we export the first and note it (Google: "not recommended").
		const jobId = createJob(grant, resources[0], body.startTime ?? null, body.endTime ?? null);
		return json({
			archiveJobId: jobId,
			accessType:
				grant.access_type === 'time-based' ? 'ACCESS_TYPE_TIME_BASED' : 'ACCESS_TYPE_ONE_TIME'
		});
	}

	// POST authorization:reset
	if (method === 'POST' && path === 'authorization:reset') {
		sql.run('UPDATE mock_grants SET revoked_at = ? WHERE id = ?', Date.now(), grant.id);
		sql.run('DELETE FROM mock_tokens WHERE grant_id = ?', grant.id);
		sql.run('DELETE FROM mock_exports WHERE grant_id = ?', grant.id);
		return json({});
	}

	// archiveJobs/{id}/portabilityArchiveState | archiveJobs/{id}:retry | archiveJobs/{id}:cancel
	const m = path.match(/^archiveJobs\/([^/:]+)(\/portabilityArchiveState|:retry|:cancel)$/);
	if (m) {
		const job = sql.get<MockJob>(
			'SELECT * FROM mock_jobs WHERE id = ? AND grant_id = ?',
			m[1],
			grant.id
		);
		if (!job) return apiError(404, 'NOT_FOUND', 'Archive job not found');
		advance(job);
		if (method === 'GET' && m[2] === '/portabilityArchiveState') return json(stateBody(job));
		if (method === 'POST' && m[2] === ':retry') {
			if (job.state !== 'FAILED')
				return apiError(400, 'FAILED_PRECONDITION', 'Only FAILED jobs can be retried.');
			if (job.attempt + 1 > MAX_RETRIES)
				return apiError(400, 'FAILED_PRECONDITION', `Retry limit (${MAX_RETRIES}) reached.`);
			const newId = createJob(grant, job.group_id, job.start_time, job.end_time, job.attempt + 1);
			return json({ archiveJobId: newId });
		}
		if (method === 'POST' && m[2] === ':cancel') {
			if (grant.access_type !== 'time-based')
				return apiError(
					400,
					'FAILED_PRECONDITION',
					'Cancel is only available for time-based access.'
				);
			if (job.state !== 'IN_PROGRESS')
				return apiError(400, 'FAILED_PRECONDITION', 'Only IN_PROGRESS jobs can be cancelled.');
			sql.run("UPDATE mock_jobs SET state = 'CANCELLED' WHERE id = ?", job.id);
			sql.run(
				'DELETE FROM mock_exports WHERE grant_id = ? AND group_id = ?',
				grant.id,
				job.group_id
			); // frees quota
			return json({});
		}
	}

	return apiError(404, 'NOT_FOUND', `No such method: ${method} /v1/${path}`);
}

/** The user whose Chirp a grant exports (null for grants made before they were tied to a user). */
export function sessionOfMockGrant(grantId: string): string | null {
	return (
		sql.get<{ session_id: string | null }>(
			'SELECT session_id FROM mock_grants WHERE id = ?',
			grantId
		)?.session_id ?? null
	);
}

export function getMockJobForDownload(jobId: string) {
	const job = sql.get<MockJob>('SELECT * FROM mock_jobs WHERE id = ?', jobId);
	return job && advance(job).state === 'COMPLETE' ? job : null;
}
