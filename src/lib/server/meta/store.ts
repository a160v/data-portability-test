import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sql } from '../db';
import { env } from '../env';
import type { Vertical } from './config';

/** Received files live on disk, one folder per session; metadata lives in sqlite. */
const sessionDir = (sessionId: string) => join(resolve(env.dataDir), 'meta', sessionId);

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);
/** Only these are ever served inline. SVG is deliberately absent: it can carry script. */
export const isImageMime = (mime: string | null | undefined) =>
	IMAGE_MIMES.has((mime ?? '').toLowerCase());

interface ItemRow {
	id: string;
	grant_id: string;
	vertical: Vertical;
	type: string;
	name: string;
	mime: string | null;
	bytes: number;
	file_path: string | null;
	meta_json: string;
	received_at: number;
}

export interface MetaItem {
	id: string;
	vertical: Vertical;
	type: string;
	name: string;
	mime: string | null;
	bytes: number;
	hasFile: boolean;
	isImage: boolean;
	receivedAt: number;
	/** The metadata exactly as Meta sent it (the JSON envelope). */
	meta: unknown;
}

const toItem = (r: ItemRow): MetaItem => ({
	id: r.id,
	vertical: r.vertical,
	type: r.type,
	name: r.name,
	mime: r.mime,
	bytes: r.bytes,
	hasFile: Boolean(r.file_path),
	isImage: isImageMime(r.mime),
	receivedAt: r.received_at,
	meta: JSON.parse(r.meta_json) as unknown
});

export function usedBytes(sessionId: string): number {
	return (
		sql.get<{ n: number }>(
			'SELECT COALESCE(SUM(bytes), 0) AS n FROM meta_items WHERE session_id = ?',
			sessionId
		)?.n ?? 0
	);
}

export function findDuplicate(sessionId: string, dedupKey: string): string | undefined {
	return sql.get<{ id: string }>(
		'SELECT id FROM meta_items WHERE session_id = ? AND dedup_key = ?',
		sessionId,
		dedupKey
	)?.id;
}

export function saveItem(opts: {
	id: string;
	sessionId: string;
	grantId: string;
	vertical: Vertical;
	type: string;
	name: string;
	dedupKey: string;
	meta: unknown;
	/** Size of the JSON metadata when there's no file. */
	jsonBytes: number;
	file?: { bytes: Buffer; mime: string };
}) {
	let filePath: string | null = null;
	if (opts.file) {
		const dir = sessionDir(opts.sessionId);
		mkdirSync(dir, { recursive: true });
		// The file is named by our random id, never by anything Meta sent: no path traversal.
		filePath = join(dir, opts.id);
		writeFileSync(filePath, opts.file.bytes);
	}
	try {
		sql.run(
			`INSERT INTO meta_items (id, session_id, grant_id, vertical, type, name, dedup_key, mime, bytes, file_path, meta_json, received_at)
			 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
			opts.id,
			opts.sessionId,
			opts.grantId,
			opts.vertical,
			opts.type,
			opts.name,
			opts.dedupKey,
			opts.file?.mime ?? null,
			opts.file?.bytes.length ?? opts.jsonBytes,
			filePath,
			JSON.stringify(opts.meta),
			Date.now()
		);
	} catch (e) {
		if (filePath) rmSync(filePath, { force: true });
		throw e;
	}
}

export function listItems(sessionId: string, limit = 300): MetaItem[] {
	return sql
		.all<ItemRow>(
			'SELECT * FROM meta_items WHERE session_id = ? ORDER BY received_at DESC LIMIT ?',
			sessionId,
			limit
		)
		.map(toItem);
}

export function summarize(sessionId: string) {
	return sql.all<{ vertical: Vertical; count: number; bytes: number }>(
		`SELECT vertical, COUNT(*) AS count, COALESCE(SUM(bytes), 0) AS bytes
		 FROM meta_items WHERE session_id = ? GROUP BY vertical`,
		sessionId
	);
}

/** Bytes of an item owned by this session, or null. Ownership is checked in the query. */
export function readItemFile(sessionId: string, id: string) {
	const row = sql.get<ItemRow>(
		'SELECT * FROM meta_items WHERE id = ? AND session_id = ? AND file_path IS NOT NULL',
		id,
		sessionId
	);
	if (!row?.file_path) return null;
	try {
		return { bytes: readFileSync(row.file_path), mime: row.mime ?? '', name: row.name };
	} catch {
		return null;
	}
}

/** "Delete received data": files and rows. Grants stay (revoke them separately). */
export function deleteReceivedItems(sessionId: string) {
	rmSync(sessionDir(sessionId), { recursive: true, force: true });
	sql.run('DELETE FROM meta_items WHERE session_id = ?', sessionId);
}

/** Everything about a session: received data, grants, codes and tokens. */
export function deleteMetaSessionData(sessionId: string) {
	deleteReceivedItems(sessionId);
	const grants = sql.all<{ id: string }>(
		'SELECT id FROM meta_grants WHERE session_id = ?',
		sessionId
	);
	for (const g of grants) {
		sql.run('DELETE FROM meta_tokens WHERE grant_id = ?', g.id);
		sql.run('DELETE FROM meta_codes WHERE grant_id = ?', g.id);
	}
	sql.run('DELETE FROM meta_grants WHERE session_id = ?', sessionId);
}

/** Same retention as downloaded archives (ARCHIVE_TTL_HOURS), plus expired codes and tokens. */
export function purgeExpiredMetaData() {
	const cutoff = Date.now() - env.archiveTtlHours * 3600_000;
	for (const r of sql.all<{ id: string; file_path: string | null }>(
		'SELECT id, file_path FROM meta_items WHERE received_at < ?',
		cutoff
	)) {
		if (r.file_path) rmSync(r.file_path, { force: true });
		sql.run('DELETE FROM meta_items WHERE id = ?', r.id);
	}
	const now = Date.now();
	sql.run('DELETE FROM meta_codes WHERE expires_at < ?', now - 3600_000);
	sql.run('DELETE FROM meta_tokens WHERE expires_at < ?', now - 7 * 864e5);
}
