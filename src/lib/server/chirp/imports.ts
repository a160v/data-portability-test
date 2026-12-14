import { error } from '@sveltejs/kit';
import { randomId } from '../crypto';
import { sql } from '../db';
import { getGrant } from '../portability/grants';
import { initiateExports, listJobs, pollJob, retryJob, type Job } from '../portability/jobs';
import {
	deleteArchive,
	ensureDownloaded,
	localArchivePart,
	readImportEntries
} from '../portability/archive';
import type { JobState, TimeRange } from '../portability/types';
import {
	ACTIVITY_PERIODS,
	IMPORT_CATEGORIES,
	IMPORT_GROUPS,
	type ActivityPeriod
} from '../../chirp/catalog';
import { mapGoogleGroup, type DraftProfile } from './google-mapping';
import { addItems, setProfile } from './store';

/**
 * "Bring my content to Chirp": one import = the Google groups a user chose, the grant they gave
 * for them, and the export jobs that grant started. The flow:
 *
 *   awaiting_consent  user was sent to Google's consent screen (createImport)
 *   collecting        consent saved, exports started, waiting for Google (startExportsForImport)
 *   done              the user reviewed what came back and Chirp stored it (runImport)
 *
 * Nothing reaches Chirp before the user has seen what is in each export and confirmed it.
 */

export type ImportStatus = 'awaiting_consent' | 'collecting' | 'done';

export interface ImportCounts {
	added: number;
	duplicates: number;
	profile: boolean;
	byGroup: Record<string, { added: number; duplicates: number }>;
}

export interface ChirpImport {
	id: string;
	grantId: string | null;
	groups: string[];
	range: TimeRange | null;
	status: ImportStatus;
	/** group → why its export could not be started */
	startErrors: Record<string, string>;
	counts: ImportCounts | null;
	createdAt: number;
	finishedAt: number | null;
}

interface ImportRow {
	id: string;
	grant_id: string | null;
	groups_json: string;
	range_json: string | null;
	status: ImportStatus;
	start_errors_json: string | null;
	counts_json: string | null;
	created_at: number;
	finished_at: number | null;
}

const toImport = (r: ImportRow): ChirpImport => ({
	id: r.id,
	grantId: r.grant_id,
	groups: JSON.parse(r.groups_json) as string[],
	range: r.range_json ? (JSON.parse(r.range_json) as TimeRange) : null,
	status: r.status,
	startErrors: r.start_errors_json
		? (JSON.parse(r.start_errors_json) as Record<string, string>)
		: {},
	counts: r.counts_json ? (JSON.parse(r.counts_json) as ImportCounts) : null,
	createdAt: r.created_at,
	finishedAt: r.finished_at
});

export function getImport(id: string, sessionId: string): ChirpImport {
	const row = sql.get<ImportRow>(
		'SELECT * FROM chirp_imports WHERE id = ? AND session_id = ?',
		id,
		sessionId
	);
	if (!row) error(404, 'Import not found');
	return toImport(row);
}

/** The import the user most recently started, if any. */
export function latestImport(sessionId: string): ChirpImport | null {
	const row = sql.get<ImportRow>(
		"SELECT * FROM chirp_imports WHERE session_id = ? AND status != 'awaiting_consent' ORDER BY created_at DESC LIMIT 1",
		sessionId
	);
	return row ? toImport(row) : null;
}

/** How far back activity goes, as the time filter Google's API takes. */
export function rangeFor(period: ActivityPeriod, now = new Date()): TimeRange | null {
	const months = ACTIVITY_PERIODS.find((p) => p.id === period)?.months;
	if (!months) return null;
	const start = new Date(now);
	start.setUTCMonth(start.getUTCMonth() - months);
	return { start: start.toISOString() };
}

export function createImport(
	sessionId: string,
	groups: string[],
	range: TimeRange | null
): ChirpImport {
	const valid = IMPORT_GROUPS.filter((g) => groups.includes(g)); // known groups only, catalog order
	if (!valid.length) error(400, 'Pick at least one kind of content to bring over');
	const id = randomId(9);
	sql.run(
		`INSERT INTO chirp_imports (id, session_id, groups_json, range_json, status, created_at)
		 VALUES (?,?,?,?,?,?)`,
		id,
		sessionId,
		JSON.stringify(valid),
		range ? JSON.stringify(range) : null,
		'awaiting_consent',
		Date.now()
	);
	return getImport(id, sessionId);
}

/** The user said no at the consent screen: forget the import that was waiting for it. */
export function cancelImport(id: string, sessionId: string) {
	sql.run(
		"DELETE FROM chirp_imports WHERE id = ? AND session_id = ? AND status = 'awaiting_consent'",
		id,
		sessionId
	);
}

/**
 * Consent is saved: start one export job per granted group. A group the user unticked at
 * Google is simply not started (the progress page says so); a group Google refuses to start is
 * recorded with Google's reason.
 */
export async function startExportsForImport(sessionId: string, importId: string, grantId: string) {
	const imp = getImport(importId, sessionId);
	const grant = getGrant(grantId, sessionId);
	const granted = new Set([...grant.oneTime, ...grant.timeBased]);
	const wanted = imp.groups.filter((g) => granted.has(g));
	const errors: Record<string, string> = {};
	try {
		for (const r of await initiateExports(sessionId, grantId, wanted, imp.range))
			if (r.error) errors[r.groupId] = r.error;
	} catch (e) {
		const why = e instanceof Error ? e.message : String(e);
		for (const g of wanted) errors[g] = why;
	}
	sql.run(
		"UPDATE chirp_imports SET grant_id = ?, status = 'collecting', start_errors_json = ? WHERE id = ? AND session_id = ?",
		grantId,
		JSON.stringify(errors),
		importId,
		sessionId
	);
}

/**
 * "Try again" on one group that did not work: Google could not start the export (a failed
 * initiate call), or started it and then reported FAILED. Google calls both transient and allows a
 * retry without a new consent; the saved grant is used. Anything else is left alone.
 */
export async function retryGroup(sessionId: string, imp: ChirpImport, group: string) {
	if (imp.status !== 'collecting' || !imp.grantId)
		error(409, 'This import is not waiting for Google any more.');
	const row = importProgress(sessionId, imp).find((p) => p.group === group);
	if (!row) error(400, 'That kind of content is not part of this import.');

	if (row.state === 'failed') {
		await retryJob(row.jobId, sessionId); // Google: a failed job can be retried up to 3 times
		return;
	}
	if (row.state !== 'not_started') error(409, 'Nothing failed here, so there is nothing to retry.');

	const [result] = await initiateExports(sessionId, imp.grantId, [group], imp.range);
	const errors = { ...imp.startErrors };
	if (result?.error) errors[group] = result.error;
	else delete errors[group];
	sql.run(
		'UPDATE chirp_imports SET start_errors_json = ? WHERE id = ? AND session_id = ?',
		JSON.stringify(errors),
		imp.id,
		sessionId
	);
	if (result?.error) error(502, result.error);
}

/**
 * "Discard this import": nothing was added to Chirp. The downloaded copies of the exports are
 * deleted now rather than at the end of the retention period.
 */
export function discardImport(sessionId: string, imp: ChirpImport) {
	for (const p of importProgress(sessionId, imp)) if ('jobId' in p) deleteArchive(p.jobId);
	sql.run(
		"DELETE FROM chirp_imports WHERE id = ? AND session_id = ? AND status != 'done'",
		imp.id,
		sessionId
	);
}

// ---------- progress ----------

export type GroupProgress =
	| { group: string; state: 'waiting' }
	| { group: string; state: 'not_granted' }
	| { group: string; state: 'not_started'; error: string }
	| {
			group: string;
			state: JobState;
			jobId: string;
			error: string | null;
			/** The export's ZIP files, for the optional "Download ZIP" buttons. bytes: null = not on this server yet. */
			zip: { part: number; bytes: number | null }[];
	  };

export function importProgress(sessionId: string, imp: ChirpImport): GroupProgress[] {
	if (imp.status === 'awaiting_consent' || !imp.grantId)
		return imp.groups.map((group) => ({ group, state: 'waiting' }));
	let granted = new Set<string>();
	try {
		const g = getGrant(imp.grantId, sessionId);
		granted = new Set([...g.oneTime, ...g.timeBased]);
	} catch {
		/* grant deleted ("Delete everything"): every group falls through to not_started */
	}
	const jobs = listJobs(sessionId).filter((j) => j.grantId === imp.grantId);
	return imp.groups.map((group): GroupProgress => {
		if (!granted.has(group)) return { group, state: 'not_granted' };
		if (imp.startErrors[group])
			return { group, state: 'not_started', error: imp.startErrors[group] };
		const job = jobs.find((j) => j.groupId === group); // newest first
		return job
			? {
					group,
					state: job.state,
					jobId: job.id,
					error: job.error,
					zip:
						job.state === 'complete'
							? Array.from({ length: job.urlCount }, (_, part) => ({
									part,
									bytes: localArchivePart(job.id, sessionId, part)?.bytes ?? null
								}))
							: []
				}
			: { group, state: 'not_started', error: 'No export was started for this group.' };
	});
}

/**
 * A completed export is copied to disk straight away. Google's one-time access tokens last about
 * an hour and cannot be renewed, so waiting for the user to open the review page could mean
 * Chirp can no longer ask Google for a download link.
 */
export async function keepIfImport(job: Job, sessionId: string) {
	if (job.state !== 'complete') return;
	const owned = sql.get(
		"SELECT 1 AS x FROM chirp_imports WHERE grant_id = ? AND session_id = ? AND status = 'collecting'",
		job.grantId,
		sessionId
	);
	if (!owned) return;
	try {
		await ensureDownloaded(job.id, sessionId);
	} catch (e) {
		console.error('[chirp import] could not keep export', job.id, e);
	}
}

/** "Check now": ask Google about every export still running, instead of waiting for the poller. */
export async function checkNow(sessionId: string, imp: ChirpImport) {
	if (!imp.grantId) return;
	for (const p of importProgress(sessionId, imp)) {
		if (p.state !== 'in_progress') continue;
		const job = listJobs(sessionId).find((j) => j.id === p.jobId);
		if (job) await keepIfImport(await pollJob(job, sessionId), sessionId);
	}
}

// ---------- review and import ----------

export interface GroupPreview {
	group: string;
	label: string;
	items: number;
	withPictures: number;
	skipped: number;
	notes: string[];
	profile: DraftProfile | null;
	/** A few lines to recognise the content by. */
	sample: { text: string; time: string | null }[];
}

const SAMPLE_SIZE = 4;
const labelOf = (group: string) => IMPORT_CATEGORIES.find((c) => c.group === group)?.label ?? group;

/** Reads the finished exports and reports what Chirp would add. Stores nothing. */
export async function previewImport(sessionId: string, imp: ChirpImport): Promise<GroupPreview[]> {
	const out: GroupPreview[] = [];
	for (const p of importProgress(sessionId, imp)) {
		if (p.state !== 'complete') continue;
		const m = mapGoogleGroup(p.group, await readImportEntries(p.jobId, sessionId));
		out.push({
			group: p.group,
			label: labelOf(p.group),
			items: m.items.length,
			withPictures: m.items.filter((i) => i.image).length,
			skipped: m.skipped,
			notes: m.notes,
			profile: m.profile,
			sample: m.items.slice(0, SAMPLE_SIZE).map((i) => ({
				text: i.body || i.title || '(picture)',
				time: i.time ?? null
			}))
		});
	}
	return out;
}

/** Store the chosen groups on Chirp. Safe to run twice: items already there are not added again. */
export async function runImport(
	sessionId: string,
	imp: ChirpImport,
	chosen: string[]
): Promise<ImportCounts> {
	const ready = new Map<string, string>(); // group → job id
	for (const p of importProgress(sessionId, imp))
		if (p.state === 'complete') ready.set(p.group, p.jobId);
	const groups = imp.groups.filter((g) => chosen.includes(g) && ready.has(g));
	if (!groups.length) error(400, 'Nothing selected, or the selected exports are not finished yet');

	const counts: ImportCounts = { added: 0, duplicates: 0, profile: false, byGroup: {} };
	for (const group of groups) {
		const m = mapGoogleGroup(group, await readImportEntries(ready.get(group)!, sessionId));
		if (m.profile) {
			setProfile(sessionId, m.profile);
			counts.profile = true;
		}
		const r = addItems(sessionId, imp.id, m.items);
		counts.byGroup[group] = { added: r.added, duplicates: r.duplicates };
		counts.added += r.added;
		counts.duplicates += r.duplicates;
	}
	sql.run(
		"UPDATE chirp_imports SET status = 'done', counts_json = ?, finished_at = ? WHERE id = ? AND session_id = ?",
		JSON.stringify(counts),
		Date.now(),
		imp.id,
		sessionId
	);
	return counts;
}
