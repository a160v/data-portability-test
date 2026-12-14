import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomId } from '../crypto';
import { db, sql } from '../db';
import { env } from '../env';

/**
 * What a user has on Chirp. There is no seeded or fake content: a new user's Chirp is empty, and
 * everything on it arrived through an import (see imports.ts). Rows belong to a workshop session.
 *
 * Content is deleted ARCHIVE_TTL_HOURS after it was imported, like every other copy of user data
 * this app holds, unless the user deletes it sooner.
 */

export type ChirpKind = 'post' | 'video' | 'library' | 'comment' | 'following' | 'watch' | 'search';
export const CHIRP_KINDS: ChirpKind[] = [
	'post',
	'video',
	'library',
	'comment',
	'following',
	'watch',
	'search'
];

/** Everything else the source said about an item: label → text (or a list of texts), in source order. */
export type Meta = Record<string, string | string[]>;

export interface ChirpItem {
	id: string;
	kind: ChirpKind;
	/** Posts: a headline, if the source had one. Comments: what it was written on. Following: the name. */
	title: string;
	body: string;
	url: string | null;
	/** ISO 8601, when it happened at the source. */
	time: string | null;
	hasImage: boolean;
	meta: Meta | null;
	importedAt: number;
}

export interface ChirpProfile {
	name: string;
	handle: string;
	bio: string;
	country: string | null;
	/** When this Chirp account was created: the session start. */
	joinedAt: number;
	/** false: nothing has been imported, so name and handle are placeholders. */
	imported: boolean;
}

/** An item about to be stored. */
export interface NewItem {
	kind: ChirpKind;
	/** Id of the item at its source. Same source_key twice for one user = stored once. */
	sourceKey: string;
	title?: string;
	body?: string;
	url?: string;
	time?: string;
	meta?: Meta;
	image?: { bytes: Uint8Array; mime: string };
}

interface ItemRow {
	id: string;
	kind: ChirpKind;
	title: string;
	body: string;
	url: string | null;
	time: string | null;
	media_path: string | null;
	media_mime: string | null;
	meta_json: string | null;
	imported_at: number;
}

/** Stored as written by addItems, so it parses; a damaged row just has no details. */
function parseMeta(raw: string | null): Meta | null {
	if (!raw) return null;
	try {
		const m: unknown = JSON.parse(raw);
		return m && typeof m === 'object' && !Array.isArray(m) ? (m as Meta) : null;
	} catch {
		return null;
	}
}

/** A hard ceiling on one item's details, whatever the mapper let through. */
const MAX_META_JSON = 24_000;

const toItem = (r: ItemRow): ChirpItem => ({
	id: r.id,
	kind: r.kind,
	title: r.title,
	body: r.body,
	url: r.url,
	time: r.time,
	hasImage: Boolean(r.media_path),
	meta: parseMeta(r.meta_json),
	importedAt: r.imported_at
});

const mediaDir = (sessionId: string) => join(resolve(env.dataDir), 'chirp', sessionId);

/** Only these are ever served inline. SVG is deliberately absent: it can carry script. */
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** Stop one session filling the disk: imported pictures are capped in total. */
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

// ---------- profile ----------

export function getProfile(sessionId: string): ChirpProfile {
	const joinedAt =
		sql.get<{ created_at: number }>('SELECT created_at FROM sessions WHERE id = ?', sessionId)
			?.created_at ?? Date.now();
	const row = sql.get<{
		name: string;
		handle: string;
		bio: string;
		country: string | null;
	}>('SELECT name, handle, bio, country FROM chirp_profile WHERE session_id = ?', sessionId);
	return row
		? { ...row, joinedAt, imported: true }
		: { name: 'You', handle: '@you', bio: '', country: null, joinedAt, imported: false };
}

export function setProfile(
	sessionId: string,
	p: { name: string; handle: string; bio: string; country: string | null }
) {
	sql.run(
		`INSERT INTO chirp_profile (session_id, name, handle, bio, country, imported_at) VALUES (?,?,?,?,?,?)
		 ON CONFLICT (session_id) DO UPDATE SET name = excluded.name, handle = excluded.handle,
			bio = excluded.bio, country = excluded.country, imported_at = excluded.imported_at`,
		sessionId,
		p.name,
		p.handle,
		p.bio,
		p.country,
		Date.now()
	);
}

// ---------- items ----------

export function listItems(sessionId: string, kind: ChirpKind, limit = 500): ChirpItem[] {
	return sql
		.all<ItemRow>(
			`SELECT * FROM chirp_items WHERE session_id = ? AND kind = ?
			 ORDER BY COALESCE(time, '') DESC, imported_at DESC LIMIT ?`,
			sessionId,
			kind,
			limit
		)
		.map(toItem);
}

export function countItems(sessionId: string): Record<ChirpKind, number> {
	const out = Object.fromEntries(CHIRP_KINDS.map((k) => [k, 0])) as Record<ChirpKind, number>;
	for (const r of sql.all<{ kind: ChirpKind; n: number }>(
		'SELECT kind, COUNT(*) AS n FROM chirp_items WHERE session_id = ? GROUP BY kind',
		sessionId
	))
		out[r.kind] = r.n;
	return out;
}

/** Items of one kind inside an optional time window, newest first. For exports (which have no limit). */
export function itemsInRange(
	sessionId: string,
	kind: ChirpKind,
	range: { start?: string | null; end?: string | null } = {}
): ChirpItem[] {
	const start = range.start ? Date.parse(range.start) : -Infinity;
	const end = range.end ? Date.parse(range.end) : Infinity;
	return listItems(sessionId, kind, 1_000_000).filter((i) => {
		const t = i.time ? Date.parse(i.time) : NaN;
		return Number.isNaN(t) || (t >= start && t <= end);
	});
}

function mediaBytesUsed(sessionId: string) {
	const rows = sql.all<{ media_path: string }>(
		'SELECT media_path FROM chirp_items WHERE session_id = ? AND media_path IS NOT NULL',
		sessionId
	);
	let n = 0;
	for (const r of rows) {
		try {
			n += statSync(r.media_path).size;
		} catch {
			/* file gone: counts as nothing */
		}
	}
	return n;
}

/**
 * Store items, skipping any the user already has (same kind and source_key). One transaction:
 * either the whole batch lands or none of it does.
 */
export function addItems(sessionId: string, importId: string, items: NewItem[]) {
	let added = 0;
	let duplicates = 0;
	let imagesDropped = 0;
	let mediaUsed = mediaBytesUsed(sessionId);
	const written: string[] = [];
	const d = db();
	const insert = d.prepare(
		`INSERT OR IGNORE INTO chirp_items
			(id, session_id, kind, source_key, title, body, url, time, media_path, media_mime, meta_json, import_id, imported_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
	);
	d.exec('BEGIN');
	try {
		for (const it of items) {
			const id = randomId(9);
			let path: string | null = null;
			let mime: string | null = null;
			if (it.image) {
				if (
					IMAGE_MIMES.has(it.image.mime) &&
					mediaUsed + it.image.bytes.length <= MAX_MEDIA_BYTES
				) {
					mkdirSync(mediaDir(sessionId), { recursive: true });
					// Named by our own random id, never by anything from the archive: no path traversal.
					path = join(mediaDir(sessionId), id);
					writeFileSync(path, it.image.bytes);
					written.push(path);
					mime = it.image.mime;
					mediaUsed += it.image.bytes.length;
				} else imagesDropped++;
			}
			const metaJson = it.meta ? JSON.stringify(it.meta) : null;
			const res = insert.run(
				id,
				sessionId,
				it.kind,
				it.sourceKey,
				it.title ?? '',
				it.body ?? '',
				it.url ?? null,
				it.time ?? null,
				path,
				mime,
				metaJson && metaJson.length <= MAX_META_JSON ? metaJson : null,
				importId,
				Date.now()
			);
			if (res.changes) added++;
			else {
				duplicates++;
				if (path) {
					rmSync(path, { force: true });
					written.splice(written.indexOf(path), 1);
				}
			}
		}
		d.exec('COMMIT');
	} catch (e) {
		d.exec('ROLLBACK');
		for (const p of written) rmSync(p, { force: true });
		throw e;
	}
	return { added, duplicates, imagesDropped };
}

/** The picture of an item this session owns, or null. Ownership is checked in the query. */
export function readImage(sessionId: string, id: string) {
	const row = sql.get<{ media_path: string; media_mime: string }>(
		'SELECT media_path, media_mime FROM chirp_items WHERE id = ? AND session_id = ? AND media_path IS NOT NULL',
		id,
		sessionId
	);
	if (!row || !IMAGE_MIMES.has(row.media_mime)) return null;
	try {
		return { bytes: readFileSync(row.media_path), mime: row.media_mime };
	} catch {
		return null;
	}
}

// ---------- deletion and retention ----------

/** "Delete my Chirp content": items, pictures and profile. Import history stays (it holds no content). */
export function deleteChirpContent(sessionId: string) {
	rmSync(mediaDir(sessionId), { recursive: true, force: true });
	sql.run('DELETE FROM chirp_items WHERE session_id = ?', sessionId);
	sql.run('DELETE FROM chirp_profile WHERE session_id = ?', sessionId);
}

/** Everything Chirp holds for a session (called by "Delete everything"). */
export function deleteChirpSessionData(sessionId: string) {
	deleteChirpContent(sessionId);
	sql.run('DELETE FROM chirp_imports WHERE session_id = ?', sessionId);
}

/** Same retention as downloaded archives (ARCHIVE_TTL_HOURS). */
export function purgeExpiredChirpData() {
	const cutoff = Date.now() - env.archiveTtlHours * 3600_000;
	for (const r of sql.all<{ id: string; media_path: string | null }>(
		'SELECT id, media_path FROM chirp_items WHERE imported_at < ?',
		cutoff
	)) {
		if (r.media_path) rmSync(r.media_path, { force: true });
		sql.run('DELETE FROM chirp_items WHERE id = ?', r.id);
	}
	sql.run('DELETE FROM chirp_profile WHERE imported_at < ?', cutoff);
	// Import rows that never got anywhere (the user left at the consent screen).
	sql.run(
		"DELETE FROM chirp_imports WHERE status = 'awaiting_consent' AND created_at < ?",
		Date.now() - 3600_000
	);
	sql.run('DELETE FROM chirp_imports WHERE created_at < ?', cutoff);
}

/** When the oldest piece of this user's Chirp content will be deleted, or null if there is none. */
export function purgeAt(sessionId: string): number | null {
	const oldest = sql.get<{ t: number | null }>(
		`SELECT MIN(t) AS t FROM (
			SELECT MIN(imported_at) AS t FROM chirp_items WHERE session_id = ?
			UNION ALL SELECT imported_at AS t FROM chirp_profile WHERE session_id = ?)`,
		sessionId,
		sessionId
	)?.t;
	return oldest ? oldest + env.archiveTtlHours * 3600_000 : null;
}
