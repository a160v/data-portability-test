import { error } from '@sveltejs/kit';
import { decrypt, encrypt, pkcePair, randomId } from '../crypto';
import { sql } from '../db';
import { getProvider } from './registry';
import type { AccessType, GrantedAccess, TimeRange, TokenSet } from './types';

const STATE_TTL_MS = 10 * 60 * 1000;

export interface Grant {
	id: string;
	sessionId: string;
	provider: string;
	accessType: AccessType | 'mixed' | null;
	requested: string[];
	oneTime: string[];
	timeBased: string[];
	/** requested but not granted (partial consent) */
	missing: string[];
	range: TimeRange | null;
	createdAt: number;
	expiresAt: number | null;
	revokedAt: number | null;
}

interface GrantRow {
	id: string;
	session_id: string;
	provider: string;
	access_type: string | null;
	requested_json: string;
	one_time_json: string;
	time_based_json: string;
	range_json: string | null;
	tokens_enc: string | null;
	created_at: number;
	expires_at: number | null;
	revoked_at: number | null;
}

function toGrant(r: GrantRow): Grant {
	const requested = JSON.parse(r.requested_json) as string[];
	const oneTime = JSON.parse(r.one_time_json) as string[];
	const timeBased = JSON.parse(r.time_based_json) as string[];
	const granted = new Set([...oneTime, ...timeBased]);
	return {
		id: r.id,
		sessionId: r.session_id,
		provider: r.provider,
		accessType: r.access_type as Grant['accessType'],
		requested,
		oneTime,
		timeBased,
		missing: requested.filter((g) => !granted.has(g)),
		range: r.range_json ? (JSON.parse(r.range_json) as TimeRange) : null,
		createdAt: r.created_at,
		expiresAt: r.expires_at,
		revokedAt: r.revoked_at
	};
}

// ---------- OAuth state (CSRF + PKCE) ----------

/**
 * What the user was doing when they left for the consent screen. Stored server side (never in the
 * URL), so the callback can only ever continue into a flow this session started.
 */
export interface AuthFlow {
	kind: 'import';
	/** chirp_imports.id */
	importId: string;
}

export function createAuthState(
	sessionId: string,
	provider: string,
	groups: string[],
	range: TimeRange | null,
	flow: AuthFlow | null = null
) {
	const state = randomId();
	const { verifier, challenge } = pkcePair();
	sql.run('DELETE FROM oauth_states WHERE created_at < ?', Date.now() - STATE_TTL_MS);
	sql.run(
		'INSERT INTO oauth_states (state, session_id, provider, verifier, groups_json, range_json, flow_json, created_at) VALUES (?,?,?,?,?,?,?,?)',
		state,
		sessionId,
		provider,
		verifier,
		JSON.stringify(groups),
		range ? JSON.stringify(range) : null,
		flow ? JSON.stringify(flow) : null,
		Date.now()
	);
	return { state, challenge };
}

export function consumeAuthState(state: string, sessionId: string, provider: string) {
	const row = sql.get<{
		verifier: string;
		groups_json: string;
		range_json: string | null;
		flow_json: string | null;
		created_at: number;
		session_id: string;
		provider: string;
	}>('SELECT * FROM oauth_states WHERE state = ?', state);
	sql.run('DELETE FROM oauth_states WHERE state = ?', state);
	if (
		!row ||
		row.session_id !== sessionId ||
		row.provider !== provider ||
		row.created_at < Date.now() - STATE_TTL_MS
	) {
		error(400, 'Invalid or expired OAuth state. Start the flow again.');
	}
	return {
		verifier: row.verifier,
		groups: JSON.parse(row.groups_json) as string[],
		range: row.range_json ? (JSON.parse(row.range_json) as TimeRange) : null,
		flow: row.flow_json ? (JSON.parse(row.flow_json) as AuthFlow) : null
	};
}

// ---------- grants ----------

export function saveGrant(opts: {
	sessionId: string;
	provider: string;
	requested: string[];
	access: GrantedAccess;
	range: TimeRange | null;
	tokens: TokenSet;
}): string {
	const id = randomId(9);
	const { oneTime, timeBased } = opts.access;
	const accessType =
		oneTime.length && timeBased.length
			? 'mixed'
			: timeBased.length
				? 'time-based'
				: oneTime.length
					? 'one-time'
					: null;
	sql.run(
		`INSERT INTO grants (id, session_id, provider, access_type, requested_json, one_time_json, time_based_json, range_json, tokens_enc, created_at, expires_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
		id,
		opts.sessionId,
		opts.provider,
		accessType,
		JSON.stringify(opts.requested),
		JSON.stringify(oneTime),
		JSON.stringify(timeBased),
		opts.range ? JSON.stringify(opts.range) : null,
		encrypt(JSON.stringify(opts.tokens)),
		Date.now(),
		opts.tokens.refreshExpiresAt ?? null
	);
	return id;
}

/** Google resets a grant itself this long after the first export started with it. */
const AUTO_RESET_MS = 14 * 864e5;

/**
 * Resource groups the provider most likely still holds consent for, for grants this session
 * made: group id → grant id. A grant counts until it is revoked, its consent has expired, or (no
 * refresh token) the provider's own automatic reset has run. Used to avoid asking for the same
 * scopes twice, which Google refuses with "Error 400: invalid_request" (incremental auth).
 */
export function coveredGroups(sessionId: string, provider: string): Map<string, string> {
	const now = Date.now();
	const firstExport = new Map(
		sql
			.all<{ grant_id: string; first: number }>(
				'SELECT grant_id, MIN(created_at) AS first FROM jobs WHERE session_id = ? GROUP BY grant_id',
				sessionId
			)
			.map((r) => [r.grant_id, r.first])
	);
	const out = new Map<string, string>();
	for (const g of listGrants(sessionId)) {
		if (g.provider !== provider || g.revokedAt) continue;
		if (g.expiresAt && g.expiresAt <= now) continue;
		const first = firstExport.get(g.id);
		if (!g.expiresAt && first && first + AUTO_RESET_MS <= now) continue;
		for (const group of [...g.oneTime, ...g.timeBased]) if (!out.has(group)) out.set(group, g.id);
	}
	return out;
}

export function listGrants(sessionId: string): Grant[] {
	return sql
		.all<GrantRow>('SELECT * FROM grants WHERE session_id = ? ORDER BY created_at DESC', sessionId)
		.map(toGrant);
}

export function getGrant(id: string, sessionId: string): Grant {
	const row = sql.get<GrantRow>(
		'SELECT * FROM grants WHERE id = ? AND session_id = ?',
		id,
		sessionId
	);
	if (!row) error(404, 'Grant not found');
	return toGrant(row);
}

export function markGrantRevoked(id: string) {
	sql.run('UPDATE grants SET revoked_at = ?, tokens_enc = NULL WHERE id = ?', Date.now(), id);
}

/** Decrypt tokens, refreshing the access token first if it is about to expire. */
export async function tokensFor(grantId: string): Promise<TokenSet> {
	const row = sql.get<GrantRow>('SELECT * FROM grants WHERE id = ?', grantId);
	if (!row?.tokens_enc)
		error(410, 'This grant has been revoked or reset. Ask the user for consent again.');
	let tokens = JSON.parse(decrypt(row.tokens_enc)) as TokenSet;
	if (tokens.expiresAt - 60_000 < Date.now()) {
		if (!tokens.refreshToken)
			error(401, 'Access token expired and no refresh token was issued (one-time access).');
		tokens = await getProvider(row.provider, row.session_id).refresh(tokens);
		sql.run(
			'UPDATE grants SET tokens_enc = ? WHERE id = ?',
			encrypt(JSON.stringify(tokens)),
			grantId
		);
	}
	return tokens;
}
