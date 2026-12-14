import { error, isHttpError } from '@sveltejs/kit';
import { randomId } from '../crypto';
import { sql } from '../db';
import { ProviderHttpError } from '../http';
import { getProvider } from './registry';
import { getGrant, markGrantRevoked, tokensFor } from './grants';
import type { JobState, TimeRange } from './types';
import { retryTransient } from './transient';

export interface Job {
	id: string;
	grantId: string;
	provider: string;
	groupId: string;
	providerJobId: string;
	accessType: string | null;
	state: JobState;
	urlCount: number;
	startTime: string | null;
	endTime: string | null;
	exportTime: string | null;
	error: string | null;
	retries: number;
	parentJobId: string | null;
	polls: number;
	nextPollAt: number | null;
	createdAt: number;
	updatedAt: number;
}

interface JobRow {
	id: string;
	session_id: string;
	grant_id: string;
	provider: string;
	group_id: string;
	provider_job_id: string;
	access_type: string | null;
	state: JobState;
	url_count: number;
	start_time: string | null;
	end_time: string | null;
	export_time: string | null;
	error: string | null;
	retries: number;
	parent_job_id: string | null;
	polls: number;
	next_poll_at: number | null;
	created_at: number;
	updated_at: number;
}

const toJob = (r: JobRow): Job => ({
	id: r.id,
	grantId: r.grant_id,
	provider: r.provider,
	groupId: r.group_id,
	providerJobId: r.provider_job_id,
	accessType: r.access_type,
	state: r.state,
	urlCount: r.url_count,
	startTime: r.start_time,
	endTime: r.end_time,
	exportTime: r.export_time,
	error: r.error,
	retries: r.retries,
	parentJobId: r.parent_job_id,
	polls: r.polls,
	nextPollAt: r.next_poll_at,
	createdAt: r.created_at,
	updatedAt: r.updated_at
});

export function listJobs(sessionId: string): Job[] {
	return sql
		.all<JobRow>('SELECT * FROM jobs WHERE session_id = ? ORDER BY created_at DESC', sessionId)
		.map(toJob);
}

export function getJob(id: string, sessionId: string): Job {
	const row = sql.get<JobRow>('SELECT * FROM jobs WHERE id = ? AND session_id = ?', id, sessionId);
	if (!row) error(404, 'Export job not found');
	return toJob(row);
}

function describe(e: unknown): string {
	if (e instanceof ProviderHttpError)
		return `${e.status}${e.reason ? ` ${e.reason}` : ''}: ${e.message}`;
	if (e && typeof e === 'object' && 'body' in e) {
		const msg = (e as { body?: { message?: unknown } }).body?.message;
		if (typeof msg === 'string') return msg;
	}
	return e instanceof Error ? e.message : String(e);
}

export interface InitiateResult {
	groupId: string;
	jobId?: string;
	error?: string;
}

/**
 * Start one export job per granted resource group.
 * Errors (e.g. 429 RESOURCE_EXHAUSTED_TIME_BASED, INVALID_ARGUMENT for time filters) are returned, not thrown:
 * they're part of what the workshop shows.
 */
export async function initiateExports(
	sessionId: string,
	grantId: string,
	groups?: string[],
	range?: TimeRange | null
): Promise<InitiateResult[]> {
	const grant = getGrant(grantId, sessionId);
	const provider = getProvider(grant.provider, sessionId);
	const granted = [...grant.oneTime, ...grant.timeBased];
	const targets = (groups?.length ? groups : granted).filter((g) => granted.includes(g));
	const effectiveRange = range === undefined ? grant.range : range;
	const tokens = await tokensFor(grantId);

	const results: InitiateResult[] = [];
	for (const groupId of targets) {
		const groupInfo = provider.resourceGroups.find((g) => g.id === groupId);
		const useRange = effectiveRange && groupInfo?.supportsTimeFilter ? effectiveRange : undefined;
		try {
			// Every attempt shows up in the HTTP inspector.
			const res = await retryTransient(() => provider.initiate(tokens, groupId, useRange));
			const id = randomId(9);
			const now = Date.now();
			sql.run(
				`INSERT INTO jobs (id, session_id, grant_id, provider, group_id, provider_job_id, access_type, state, start_time, end_time, created_at, updated_at, next_poll_at)
				 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
				id,
				sessionId,
				grantId,
				grant.provider,
				groupId,
				res.jobId,
				res.accessType ?? (grant.timeBased.includes(groupId) ? 'time-based' : 'one-time'),
				'in_progress',
				useRange?.start ?? null,
				useRange?.end ?? null,
				now,
				now,
				now + provider.pollDelayMs(0)
			);
			results.push({ groupId, jobId: id });
		} catch (e) {
			results.push({ groupId, error: describe(e) });
		}
	}
	return results;
}

/** Ask the provider for the job's state and persist it. Used by the poller and the "refresh now" button. */
export async function pollJob(job: Job, sessionId: string): Promise<Job> {
	const provider = getProvider(job.provider, sessionId);
	const now = Date.now();
	try {
		const tokens = await tokensFor(job.grantId);
		const s = await provider.getState(tokens, job.providerJobId);
		const done = s.state !== 'in_progress';
		sql.run(
			'UPDATE jobs SET state = ?, url_count = ?, export_time = ?, polls = polls + 1, error = NULL, next_poll_at = ?, updated_at = ? WHERE id = ?',
			s.state,
			s.urls.length,
			s.exportTime ?? job.exportTime,
			done ? null : now + provider.pollDelayMs(job.polls + 1),
			now,
			job.id
		);
	} catch (e) {
		sql.run(
			'UPDATE jobs SET error = ?, polls = polls + 1, next_poll_at = ?, updated_at = ? WHERE id = ?',
			describe(e),
			now + provider.pollDelayMs(job.polls + 1),
			now,
			job.id
		);
	}
	return getJob(job.id, sessionId);
}

/** Fresh signed URLs: they expire (6 h on Google), so never cache them, always ask again. */
export async function freshUrls(jobId: string, sessionId: string): Promise<string[]> {
	const job = getJob(jobId, sessionId);
	const provider = getProvider(job.provider, sessionId);
	const s = await provider.getState(await tokensFor(job.grantId), job.providerJobId);
	if (s.state !== 'complete') error(409, `Job is ${s.state}, no download URLs yet`);
	return s.urls;
}

export async function retryJob(jobId: string, sessionId: string): Promise<string> {
	const job = getJob(jobId, sessionId);
	const provider = getProvider(job.provider, sessionId);
	if (!provider.retry) error(400, `${provider.label} does not support retry`);
	if (job.state !== 'failed') error(400, 'Only failed jobs can be retried');
	const res = await provider.retry(await tokensFor(job.grantId), job.providerJobId);
	// Retry returns a NEW provider job id: record it as a new row linked to the failed one.
	const id = randomId(9);
	const now = Date.now();
	sql.run(
		`INSERT INTO jobs (id, session_id, grant_id, provider, group_id, provider_job_id, access_type, state, start_time, end_time, retries, parent_job_id, created_at, updated_at, next_poll_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		id,
		sessionId,
		job.grantId,
		job.provider,
		job.groupId,
		res.jobId,
		job.accessType,
		'in_progress',
		job.startTime,
		job.endTime,
		job.retries + 1,
		job.id,
		now,
		now,
		now + provider.pollDelayMs(0)
	);
	return id;
}

export async function cancelJob(jobId: string, sessionId: string) {
	const job = getJob(jobId, sessionId);
	const provider = getProvider(job.provider, sessionId);
	if (!provider.cancel) error(400, `${provider.label} does not support cancel`);
	await provider.cancel(await tokensFor(job.grantId), job.providerJobId);
	sql.run(
		"UPDATE jobs SET state = 'cancelled', next_poll_at = NULL, updated_at = ? WHERE id = ?",
		Date.now(),
		job.id
	);
}

/**
 * authorization:reset: revokes ALL of this app's grants for the user at the provider.
 * `atProvider` is false when the provider could not be told because the grant has no usable token
 * left: it is still forgotten locally, but the user has to remove the app at the provider.
 */
export async function resetGrant(
	grantId: string,
	sessionId: string
): Promise<{ atProvider: boolean }> {
	const grant = getGrant(grantId, sessionId);
	const provider = getProvider(grant.provider, sessionId);
	let atProvider = false;
	if (provider.reset && !grant.revokedAt) {
		try {
			await provider.reset(await tokensFor(grantId));
			atProvider = true;
		} catch (e) {
			// No credential to call authorization:reset with: the provider rejected the token (already
			// revoked there?), or tokensFor() found a one-time grant whose access token expired and has
			// no refresh token. Either way, still forget the grant locally.
			const noCredential = (e instanceof ProviderHttpError || isHttpError(e)) && e.status === 401;
			if (!noCredential) throw e;
		}
	}
	markGrantRevoked(grantId);
	sql.run(
		"UPDATE jobs SET next_poll_at = NULL WHERE grant_id = ? AND state = 'in_progress'",
		grantId
	);
	return { atProvider };
}

/** Jobs the poller should check now (across all sessions). */
export function dueJobs(): (Job & { sessionId: string })[] {
	return sql
		.all<JobRow>(
			"SELECT * FROM jobs WHERE state = 'in_progress' AND next_poll_at IS NOT NULL AND next_poll_at <= ? LIMIT 20",
			Date.now()
		)
		.map((r) => ({ ...toJob(r), sessionId: r.session_id }));
}
