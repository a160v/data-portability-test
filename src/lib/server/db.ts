import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { env } from './env';

/**
 * Single sqlite file via Node's built-in driver: no native deps for workshop laptops.
 * Tables prefixed `mock_` belong to the fake platform (it would be a separate service in real life).
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
	id TEXT PRIMARY KEY,
	created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_states (
	state TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	provider TEXT NOT NULL,
	verifier TEXT NOT NULL,
	groups_json TEXT NOT NULL,
	range_json TEXT,
	created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS grants (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	provider TEXT NOT NULL,
	access_type TEXT,
	requested_json TEXT NOT NULL,
	one_time_json TEXT NOT NULL,
	time_based_json TEXT NOT NULL,
	range_json TEXT,
	tokens_enc TEXT,
	created_at INTEGER NOT NULL,
	expires_at INTEGER,
	revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS jobs (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	grant_id TEXT NOT NULL,
	provider TEXT NOT NULL,
	group_id TEXT NOT NULL,
	provider_job_id TEXT NOT NULL,
	access_type TEXT,
	state TEXT NOT NULL,
	url_count INTEGER NOT NULL DEFAULT 0,
	start_time TEXT,
	end_time TEXT,
	export_time TEXT,
	error TEXT,
	retries INTEGER NOT NULL DEFAULT 0,
	parent_job_id TEXT,
	polls INTEGER NOT NULL DEFAULT 0,
	next_poll_at INTEGER,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS archives (
	job_id TEXT PRIMARY KEY,
	path TEXT NOT NULL,
	bytes INTEGER NOT NULL,
	downloaded_at INTEGER NOT NULL,
	purge_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS http_log (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	session_id TEXT,
	at INTEGER NOT NULL,
	provider TEXT,
	method TEXT NOT NULL,
	url TEXT NOT NULL,
	status INTEGER,
	ms INTEGER,
	request TEXT,
	response TEXT
);

-- ---- Meta destination: we are the OAuth provider and importer API, Meta is the client ----
-- Codes and tokens are stored only as SHA-256 hashes.
CREATE TABLE IF NOT EXISTS meta_grants (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	client_id TEXT NOT NULL,
	scopes_json TEXT NOT NULL,
	challenge TEXT,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	last_used_at INTEGER,
	revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS meta_codes (
	hash TEXT PRIMARY KEY,
	grant_id TEXT NOT NULL,
	redirect_uri TEXT NOT NULL,
	expires_at INTEGER NOT NULL,
	used_at INTEGER
);
CREATE TABLE IF NOT EXISTS meta_tokens (
	hash TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	grant_id TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta_items (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	grant_id TEXT NOT NULL,
	vertical TEXT NOT NULL,
	type TEXT NOT NULL,
	name TEXT NOT NULL,
	dedup_key TEXT NOT NULL,
	mime TEXT,
	bytes INTEGER NOT NULL DEFAULT 0,
	file_path TEXT,
	meta_json TEXT NOT NULL,
	received_at INTEGER NOT NULL,
	UNIQUE (session_id, dedup_key)
);
CREATE INDEX IF NOT EXISTS meta_items_session ON meta_items (session_id, received_at);

-- ---- Chirp: what a user has on the platform. Starts empty; content arrives by import ----
CREATE TABLE IF NOT EXISTS chirp_profile (
	session_id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	handle TEXT NOT NULL,
	bio TEXT NOT NULL DEFAULT '',
	country TEXT,
	imported_at INTEGER NOT NULL
);
-- One row per post / comment / followed channel / video / library item / watched video / search.
-- 'kind' says which. meta_json holds the rest of what the source said (JSON object of text values).
-- source_key is the id the item had where it came from, so importing twice adds nothing twice.
CREATE TABLE IF NOT EXISTS chirp_items (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	kind TEXT NOT NULL,
	source_key TEXT NOT NULL,
	title TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL DEFAULT '',
	url TEXT,
	time TEXT,
	media_path TEXT,
	media_mime TEXT,
	meta_json TEXT,
	import_id TEXT,
	imported_at INTEGER NOT NULL,
	UNIQUE (session_id, kind, source_key)
);
CREATE INDEX IF NOT EXISTS chirp_items_session ON chirp_items (session_id, kind, time);
-- One run of "bring my content to Chirp". status: awaiting_consent → collecting → done
CREATE TABLE IF NOT EXISTS chirp_imports (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	grant_id TEXT,
	groups_json TEXT NOT NULL,
	range_json TEXT,
	status TEXT NOT NULL,
	start_errors_json TEXT,
	counts_json TEXT,
	created_at INTEGER NOT NULL,
	finished_at INTEGER
);

-- ---- mock platform ----
CREATE TABLE IF NOT EXISTS mock_grants (
	id TEXT PRIMARY KEY,
	access_type TEXT NOT NULL,
	groups_json TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS mock_codes (
	code TEXT PRIMARY KEY,
	grant_id TEXT NOT NULL,
	challenge TEXT,
	redirect_uri TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mock_tokens (
	token TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	grant_id TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mock_jobs (
	id TEXT PRIMARY KEY,
	grant_id TEXT NOT NULL,
	group_id TEXT NOT NULL,
	start_time TEXT,
	end_time TEXT,
	export_time TEXT NOT NULL,
	ready_at INTEGER NOT NULL,
	state TEXT NOT NULL,
	attempt INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mock_exports (
	grant_id TEXT NOT NULL,
	group_id TEXT NOT NULL,
	last_export_at INTEGER NOT NULL,
	PRIMARY KEY (grant_id, group_id)
);
`;

const g = globalThis as unknown as { __dpDb?: DatabaseSync; __dpSchema?: string };

/** Create missing tables/columns. Idempotent, so it is safe to run again on an open database. */
function migrate(conn: DatabaseSync) {
	conn.exec(SCHEMA);
	// Columns added after the first release: older workshop databases do not have them yet.
	addColumn(conn, 'http_log', 'direction', "TEXT NOT NULL DEFAULT 'out'"); // also records calls we RECEIVE
	addColumn(conn, 'oauth_states', 'flow_json', 'TEXT'); // what to continue into after consent
	addColumn(conn, 'mock_grants', 'session_id', 'TEXT'); // whose Chirp content a grant exports
	addColumn(conn, 'chirp_items', 'meta_json', 'TEXT'); // details beyond title/body (videos, library)
}

function addColumn(conn: DatabaseSync, table: string, column: string, ddl: string) {
	const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
	if (!cols.some((c) => c.name === column))
		conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

export function db(): DatabaseSync {
	if (!g.__dpDb) {
		const dir = resolve(env.dataDir);
		mkdirSync(dir, { recursive: true });
		const conn = new DatabaseSync(join(dir, 'workshop.sqlite'));
		conn.exec('PRAGMA journal_mode = WAL;');
		g.__dpDb = conn;
	}
	// The connection lives on globalThis, so it survives hot reloads in `vite dev`. Without this a
	// running dev server would keep an old schema after this file changes, until restarted.
	if (g.__dpSchema !== SCHEMA) {
		migrate(g.__dpDb);
		g.__dpSchema = SCHEMA;
	}
	return g.__dpDb;
}

type Row = Record<string, unknown>;

export const sql = {
	get<T = Row>(query: string, ...params: (string | number | null)[]): T | undefined {
		return db()
			.prepare(query)
			.get(...params) as T | undefined;
	},
	all<T = Row>(query: string, ...params: (string | number | null)[]): T[] {
		return db()
			.prepare(query)
			.all(...params) as T[];
	},
	run(query: string, ...params: (string | number | null)[]) {
		return db()
			.prepare(query)
			.run(...params);
	}
};
