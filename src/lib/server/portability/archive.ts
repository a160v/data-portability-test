import { mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { strFromU8 } from 'fflate';
import { env } from '../env';
import { sql } from '../db';
import { downloadToFile } from '../http';
import { deleteMetaSessionData } from '../meta/store';
import { deleteChirpSessionData } from '../chirp/store';
import { freshUrls, getJob } from './jobs';
import { listZip, readZipEntries, type ZipEntry } from './zip';
import type { NormalizedRecord } from './types';

const archivesDir = () => resolve(env.dataDir, 'archives');

export interface ArchiveFile {
	name: string;
	bytes: number;
	kind: string;
}

export interface ArchiveSummary {
	jobId: string;
	totalBytes: number;
	files: ArchiveFile[];
	/** Archive entry paths of pictures (svg/png/jpg/gif/webp). */
	images: string[];
	recordCount: number;
	byProduct: { product: string; count: number }[];
	byMonth: { month: string; count: number }[];
	records: NormalizedRecord[];
	downloadedAt: number;
	purgeAt: number;
}

/**
 * Download every part (urls[]) of a completed job to disk, streaming (an archive of YouTube
 * videos is gigabytes). ZIPs stay zipped: entries are only read in memory, one at a time and
 * under a size cap, never extracted to disk (avoids zip-slip from untrusted archives).
 */
type Downloaded = { path: string; downloaded_at: number; purge_at: number };
const inFlight = new Map<string, Promise<Downloaded>>();

export function ensureDownloaded(jobId: string, sessionId: string): Promise<Downloaded> {
	const job = getJob(jobId, sessionId); // 404 unless this session owns the job
	const existing = sql.get<Downloaded>('SELECT * FROM archives WHERE job_id = ?', jobId);
	if (existing && existsSync(existing.path)) return Promise.resolve(existing);

	// The poller and a page can ask at the same moment: one download, both wait for it.
	let running = inFlight.get(jobId);
	if (!running) {
		running = download(jobId, sessionId, job.provider).finally(() => inFlight.delete(jobId));
		inFlight.set(jobId, running);
	}
	return running;
}

async function download(jobId: string, sessionId: string, provider: string): Promise<Downloaded> {
	const urls = await freshUrls(jobId, sessionId);
	const dir = join(archivesDir(), jobId);
	rmSync(dir, { recursive: true, force: true }); // leftovers of an earlier, failed attempt
	mkdirSync(dir, { recursive: true });
	let bytes = 0;
	try {
		for (const [i, url] of urls.entries())
			bytes += await downloadToFile(
				{ sessionId, provider },
				url,
				join(dir, `part-${i}.zip`),
				env.maxArchiveBytes
			);
	} catch (e) {
		rmSync(dir, { recursive: true, force: true });
		throw e;
	}
	const now = Date.now();
	const purgeAt = now + env.archiveTtlHours * 3600_000;
	sql.run(
		'INSERT OR REPLACE INTO archives (job_id, path, bytes, downloaded_at, purge_at) VALUES (?,?,?,?,?)',
		jobId,
		dir,
		bytes,
		now,
		purgeAt
	);
	return { path: dir, downloaded_at: now, purge_at: purgeAt };
}

/**
 * The copy of one archive part this server already holds, for handing to the user who asked for
 * it (the optional "Download ZIP" buttons). null when it has not been downloaded (or was purged).
 */
export function localArchivePart(
	jobId: string,
	sessionId: string,
	part: number
): { path: string; bytes: number } | null {
	getJob(jobId, sessionId); // 404 unless this session owns the job
	const row = sql.get<{ path: string }>('SELECT path FROM archives WHERE job_id = ?', jobId);
	if (!row || !Number.isInteger(part) || part < 0) return null;
	const path = join(row.path, `part-${part}.zip`);
	try {
		return { path, bytes: statSync(path).size };
	} catch {
		return null;
	}
}

const kindOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

const TEXT_EXTS = new Set(['csv', 'json', 'txt']);
const MAX_TEXT_ENTRY = 25 * 1024 * 1024;
const MAX_IMAGE_ENTRY = 10 * 1024 * 1024;

/** Entries worth reading into memory: small text files and pictures. Videos and the like never are. */
const readable = (e: ZipEntry) =>
	(TEXT_EXTS.has(kindOf(e.name)) && e.size <= MAX_TEXT_ENTRY) ||
	(Object.hasOwn(IMAGE_TYPES, kindOf(e.name)) && e.size <= MAX_IMAGE_ENTRY);

const partPaths = (dir: string) => {
	const out: string[] = [];
	for (let i = 0; existsSync(join(dir, `part-${i}.zip`)); i++) out.push(join(dir, `part-${i}.zip`));
	return out;
};

/** The readable entries of every part of a downloaded archive. */
export function readArchiveParts(dir: string): Record<string, Uint8Array> {
	const out: Record<string, Uint8Array> = {};
	for (const path of partPaths(dir)) {
		try {
			Object.assign(out, readZipEntries(path, readable));
		} catch {
			/* not a zip: nothing in this part can be read */
		}
	}
	return out;
}

/**
 * The entries an importer can use: CSV/JSON/text files and pictures, each under a size cap.
 * Everything else is never inflated. A Google archive of YouTube videos carries the video files
 * themselves; reading those into memory would take the server down.
 */
export async function readImportEntries(
	jobId: string,
	sessionId: string
): Promise<Record<string, Uint8Array>> {
	const a = await ensureDownloaded(jobId, sessionId); // also enforces ownership
	return readArchiveParts(a.path);
}

/** Every file in the archive with its size, from the ZIP directory alone (nothing is inflated). */
function listArchive(dir: string): ArchiveFile[] {
	const out: ArchiveFile[] = [];
	for (const path of partPaths(dir)) {
		try {
			for (const e of listZip(path))
				if (!e.name.endsWith('/')) out.push({ name: e.name, bytes: e.size, kind: kindOf(e.name) });
		} catch {
			out.push({ name: path.split('/').pop()!, bytes: statSync(path).size, kind: 'zip' });
		}
	}
	return out;
}

const IMAGE_TYPES: Record<string, string> = {
	svg: 'image/svg+xml',
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp'
};
const imageTypeOf = (name: string): string | undefined => {
	const ext = kindOf(name);
	return Object.hasOwn(IMAGE_TYPES, ext) ? IMAGE_TYPES[ext] : undefined;
};

/** Resolve a record's attachment (relative to its JSON file) to an entry that really exists in the archive. */
function resolveEntry(file: string, ref: string, entries: Record<string, Uint8Array>) {
	if (!imageTypeOf(ref)) return undefined;
	const target = posix.normalize(posix.join(posix.dirname(file), ref));
	return !target.startsWith('..') && Object.hasOwn(entries, target) ? target : undefined;
}

// Reading per image request would be wasteful (a gallery asks for dozens): keep a few archives for a minute.
const entryCache = new Map<string, { at: number; entries: Record<string, Uint8Array> }>();
async function entriesFor(jobId: string, sessionId: string) {
	const a = await ensureDownloaded(jobId, sessionId); // also enforces ownership
	const hit = entryCache.get(jobId);
	if (hit && Date.now() - hit.at < 60_000) return hit.entries;
	const entries = readArchiveParts(a.path);
	entryCache.set(jobId, { at: Date.now(), entries });
	while (entryCache.size > 3) entryCache.delete(entryCache.keys().next().value!);
	return entries;
}

/**
 * One picture from an archive. Only image entries, only by exact entry name (never a disk path).
 * The route serving it adds a sandboxing CSP because archive content is untrusted (SVG can carry script).
 */
export async function readArchiveImage(jobId: string, sessionId: string, path: string) {
	const type = imageTypeOf(path);
	if (!type) return null;
	const entries = await entriesFor(jobId, sessionId);
	return Object.hasOwn(entries, path) ? { bytes: entries[path], type } : null;
}

/**
 * Generic parser. Handles Google's "Activity record" shape (header, title, titleUrl, time, products)
 * which the mock platform deliberately mirrors. Add provider-specific parsers under
 * providers/<id>/schemas as real archives are inspected.
 */
export function parseRecords(entries: Record<string, Uint8Array>): NormalizedRecord[] {
	const records: NormalizedRecord[] = [];
	for (const [file, data] of Object.entries(entries)) {
		if (kindOf(file) !== 'json') continue;
		let parsed: unknown;
		try {
			parsed = JSON.parse(strFromU8(data));
		} catch {
			continue;
		}
		const items = Array.isArray(parsed) ? parsed : [parsed];
		for (const item of items) {
			if (!item || typeof item !== 'object') continue;
			const r = item as Record<string, unknown>;
			const title = (r.title ?? r.name ?? r.text ?? r.header) as string | undefined;
			if (!title) continue;
			records.push({
				time:
					typeof r.time === 'string'
						? r.time
						: typeof r.created_at === 'string'
							? r.created_at
							: null,
				title: String(title),
				product: Array.isArray(r.products)
					? String(r.products[0])
					: typeof r.header === 'string'
						? r.header
						: file.split('/')[0],
				// Archive content is untrusted: only allow http(s) links (no javascript: URLs in the explorer).
				url:
					typeof r.titleUrl === 'string' && /^https?:\/\//i.test(r.titleUrl)
						? r.titleUrl
						: undefined,
				image:
					typeof r.imageFile === 'string' ? resolveEntry(file, r.imageFile, entries) : undefined,
				file
			});
		}
	}
	return records.sort((a, b) => (b.time ?? '').localeCompare(a.time ?? ''));
}

export async function summarizeArchive(
	jobId: string,
	sessionId: string,
	limit = 300
): Promise<ArchiveSummary> {
	const a = await ensureDownloaded(jobId, sessionId);
	const entries = await entriesFor(jobId, sessionId);
	const files = listArchive(a.path).sort((x, y) => x.name.localeCompare(y.name));
	const records = parseRecords(entries);

	const count = (key: (r: NormalizedRecord) => string | null) => {
		const m = new Map<string, number>();
		for (const r of records) {
			const k = key(r);
			if (k) m.set(k, (m.get(k) ?? 0) + 1);
		}
		return m;
	};
	const byProduct = [...count((r) => r.product)]
		.map(([product, c]) => ({ product, count: c }))
		.sort((x, y) => y.count - x.count);
	const byMonth = [...count((r) => r.time?.slice(0, 7) ?? null)]
		.map(([month, c]) => ({ month, count: c }))
		.sort((x, y) => x.month.localeCompare(y.month));

	return {
		jobId,
		totalBytes: files.reduce((s, f) => s + f.bytes, 0),
		files,
		images: files.filter((f) => imageTypeOf(f.name)).map((f) => f.name),
		recordCount: records.length,
		byProduct,
		byMonth,
		records: records.slice(0, limit),
		downloadedAt: a.downloaded_at,
		purgeAt: a.purge_at
	};
}

export function deleteArchive(jobId: string) {
	const row = sql.get<{ path: string }>('SELECT path FROM archives WHERE job_id = ?', jobId);
	entryCache.delete(jobId);
	if (row) rmSync(row.path, { recursive: true, force: true });
	sql.run('DELETE FROM archives WHERE job_id = ?', jobId);
}

/** Data minimisation: downloaded archives are deleted after ARCHIVE_TTL_HOURS. */
export function purgeExpiredArchives() {
	for (const row of sql.all<{ job_id: string }>(
		'SELECT job_id FROM archives WHERE purge_at < ?',
		Date.now()
	))
		deleteArchive(row.job_id);
}

/** "Delete everything": local copies, jobs, grants (tokens), Chirp content and logs for this session. */
export function deleteSessionData(sessionId: string) {
	for (const j of sql.all<{ id: string }>('SELECT id FROM jobs WHERE session_id = ?', sessionId))
		deleteArchive(j.id);
	sql.run('DELETE FROM jobs WHERE session_id = ?', sessionId);
	sql.run('DELETE FROM grants WHERE session_id = ?', sessionId);
	deleteMetaSessionData(sessionId);
	deleteChirpSessionData(sessionId);
	sql.run('DELETE FROM http_log WHERE session_id = ?', sessionId);
}
