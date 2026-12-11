/**
 * OAuth 2.0 *provider* side for Meta's Export Your Information transfers.
 *
 *   Meta (client)                                   this app (provider)
 *   user picks us as destination ──redirect──▶  GET  /meta/oauth/authorize   consent screen
 *   ◀── redirect_uri?code=…&state=… ──────────────  (user approves, partial consent allowed)
 *   later, when the user submits the transfer:
 *   POST /meta/oauth/token  grant_type=authorization_code ─▶ access (+ refresh) token
 *   recurring transfers:
 *   POST /meta/oauth/token  grant_type=refresh_token      ─▶ new access token
 *   when done:
 *   POST /meta/oauth/revoke  Authorization: Bearer …      ─▶ grant revoked
 */
import { createHash } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { randomId, s256 } from '../crypto';
import { sql } from '../db';
import { logInbound } from '../http';
import {
	ACCESS_TOKEN_TTL_S,
	ALL_SCOPES,
	CODE_TTL_MS,
	GRANT_TTL_MS,
	findClient,
	safeEqual,
	type OAuthClient
} from './config';

const hash = (v: string) => createHash('sha256').update(v).digest('base64url');

// ---------------------------------------------------------------- authorize

export type AuthorizeRequest =
	| { ok: false; message: string }
	| {
			ok: true;
			client: OAuthClient;
			redirectUri: string;
			state: string;
			scopes: string[];
			challenge: string | null;
			/** The redirect_uri is trusted, so this one goes back to the client as ?error=… */
			problem: { error: string; description: string } | null;
	  };

/**
 * Validate what Meta sent to /meta/oauth/authorize. Anything wrong with client_id or redirect_uri
 * is shown to the user and NEVER redirected: never send a code to an unregistered URL.
 */
export function parseAuthorizeRequest(params: URLSearchParams): AuthorizeRequest {
	const client = findClient(params.get('client_id') ?? '');
	if (!client) return { ok: false, message: 'Unknown client_id.' };

	const redirectUri = params.get('redirect_uri') ?? '';
	if (!client.redirectUris.includes(redirectUri)) {
		return {
			ok: false,
			message: client.redirectUris.length
				? `redirect_uri is not registered for ${client.label}: ${redirectUri || '(missing)'}`
				: `No redirect URIs are registered for ${client.label}. Set META_REDIRECT_URIS.`
		};
	}

	const state = params.get('state') ?? '';
	const requested = (params.get('scope') ?? '').split(/[\s,]+/).filter(Boolean);
	// Meta may omit `scope`; then offer everything this destination supports.
	const scopes = requested.length ? [...new Set(requested)] : ALL_SCOPES;
	const challenge = params.get('code_challenge');

	let problem: { error: string; description: string } | null = null;
	const type = params.get('response_type');
	if (type && type !== 'code')
		problem = { error: 'unsupported_response_type', description: 'Only response_type=code' };
	else if (scopes.some((s) => !ALL_SCOPES.includes(s)))
		problem = {
			error: 'invalid_scope',
			description: `Unknown scope. Supported: ${ALL_SCOPES.join(' ')}`
		};
	else if (challenge && (params.get('code_challenge_method') ?? 'plain') !== 'S256')
		problem = { error: 'invalid_request', description: 'PKCE: only code_challenge_method=S256' };

	return { ok: true, client, redirectUri, state, scopes, challenge, problem };
}

/** The user approved (possibly fewer scopes than requested). Returns the one-time code. */
export function createAuthorization(opts: {
	sessionId: string;
	client: OAuthClient;
	scopes: string[];
	redirectUri: string;
	challenge: string | null;
}): string {
	const now = Date.now();
	const grantId = randomId(9);
	sql.run('DELETE FROM meta_codes WHERE expires_at < ?', now - 3600_000);
	sql.run(
		`INSERT INTO meta_grants (id, session_id, client_id, scopes_json, challenge, created_at, expires_at)
		 VALUES (?,?,?,?,?,?,?)`,
		grantId,
		opts.sessionId,
		opts.client.id,
		JSON.stringify(opts.scopes),
		opts.challenge,
		now,
		now + GRANT_TTL_MS
	);
	const code = randomId(24);
	sql.run(
		'INSERT INTO meta_codes (hash, grant_id, redirect_uri, expires_at) VALUES (?,?,?,?)',
		hash(code),
		grantId,
		opts.redirectUri,
		now + CODE_TTL_MS
	);
	return code;
}

// -------------------------------------------------------------------- token

interface GrantRow {
	id: string;
	session_id: string;
	client_id: string;
	scopes_json: string;
	challenge: string | null;
	expires_at: number;
	revoked_at: number | null;
}

const grantRow = (id: string) => sql.get<GrantRow>('SELECT * FROM meta_grants WHERE id = ?', id);

function issueAccessToken(grantId: string) {
	const token = randomId(32);
	sql.run(
		'INSERT INTO meta_tokens (hash, kind, grant_id, expires_at) VALUES (?,?,?,?)',
		hash(token),
		'access',
		grantId,
		Date.now() + ACCESS_TOKEN_TTL_S * 1000
	);
	return token;
}

function issueRefreshToken(grantId: string, expiresAt: number) {
	const token = randomId(32);
	sql.run(
		'INSERT INTO meta_tokens (hash, kind, grant_id, expires_at) VALUES (?,?,?,?)',
		hash(token),
		'refresh',
		grantId,
		expiresAt
	);
	return token;
}

function clientCredentials(authorization: string | null, params: URLSearchParams) {
	// RFC 6749 §2.3.1: HTTP Basic (form-urlencoded id:secret) or the same fields in the body.
	// Meta's docs don't say which it uses, so accept both.
	if (authorization?.toLowerCase().startsWith('basic ')) {
		const decoded = Buffer.from(authorization.slice(6).trim(), 'base64').toString('utf8');
		const i = decoded.indexOf(':');
		if (i > 0) {
			const dec = (s: string) => {
				try {
					return decodeURIComponent(s.replace(/\+/g, ' '));
				} catch {
					return s;
				}
			};
			return { id: dec(decoded.slice(0, i)), secret: dec(decoded.slice(i + 1)) };
		}
	}
	return { id: params.get('client_id') ?? '', secret: params.get('client_secret') ?? '' };
}

interface TokenResult {
	status: number;
	body: Record<string, unknown>;
	sessionId?: string;
}

const oauthError = (status: number, error: string, error_description: string): TokenResult => ({
	status,
	body: { error, error_description }
});

function handleToken(authorization: string | null, params: URLSearchParams): TokenResult {
	const creds = clientCredentials(authorization, params);
	const client = findClient(creds.id);
	if (!client || !safeEqual(creds.secret, client.secret))
		return oauthError(401, 'invalid_client', 'Unknown client or wrong client secret');

	const type = params.get('grant_type');
	const now = Date.now();

	if (type === 'authorization_code') {
		const codeValue = params.get('code') ?? '';
		const code = sql.get<{
			grant_id: string;
			redirect_uri: string;
			expires_at: number;
			used_at: number | null;
		}>('SELECT * FROM meta_codes WHERE hash = ?', hash(codeValue));
		if (!code || code.used_at || code.expires_at < now)
			return oauthError(400, 'invalid_grant', 'Code is unknown, expired or already used');
		sql.run('UPDATE meta_codes SET used_at = ? WHERE hash = ?', now, hash(codeValue));

		const grant = grantRow(code.grant_id);
		if (!grant || grant.client_id !== client.id || grant.revoked_at)
			return oauthError(400, 'invalid_grant', 'Code was not issued to this client');
		// RFC 6749 §4.1.3 requires redirect_uri to match when it was sent. Meta's docs don't say
		// it always repeats it, so only reject a *different* value.
		const redirectUri = params.get('redirect_uri');
		if (redirectUri && redirectUri !== code.redirect_uri)
			return oauthError(400, 'invalid_grant', 'redirect_uri does not match the authorization');
		if (grant.challenge) {
			const verifier = params.get('code_verifier') ?? '';
			if (!verifier || s256(verifier) !== grant.challenge)
				return oauthError(400, 'invalid_grant', 'PKCE verification failed');
		}

		return {
			status: 200,
			sessionId: grant.session_id,
			body: {
				access_token: issueAccessToken(grant.id),
				token_type: 'Bearer',
				expires_in: ACCESS_TOKEN_TTL_S,
				// Long-lived: recurring transfers (daily/weekly/monthly) depend on refreshing.
				refresh_token: issueRefreshToken(grant.id, grant.expires_at),
				refresh_token_expires_in: Math.round((grant.expires_at - now) / 1000),
				scope: (JSON.parse(grant.scopes_json) as string[]).join(' ')
			}
		};
	}

	if (type === 'refresh_token') {
		const token = sql.get<{ grant_id: string; expires_at: number }>(
			'SELECT grant_id, expires_at FROM meta_tokens WHERE hash = ? AND kind = ?',
			hash(params.get('refresh_token') ?? ''),
			'refresh'
		);
		const grant = token && grantRow(token.grant_id);
		if (!token || !grant || grant.client_id !== client.id || token.expires_at < now)
			return oauthError(400, 'invalid_grant', 'Refresh token is unknown or expired');
		if (grant.revoked_at)
			return oauthError(400, 'invalid_grant', 'This authorization was revoked by the user');
		// No new refresh token: the old one keeps working ("not received" is a valid outcome).
		return {
			status: 200,
			sessionId: grant.session_id,
			body: {
				access_token: issueAccessToken(grant.id),
				token_type: 'Bearer',
				expires_in: ACCESS_TOKEN_TTL_S,
				scope: (JSON.parse(grant.scopes_json) as string[]).join(' ')
			}
		};
	}

	return oauthError(
		400,
		'unsupported_grant_type',
		'Use authorization_code or refresh_token (got ' + (type ?? 'nothing') + ')'
	);
}

const noStore = { 'cache-control': 'no-store', pragma: 'no-cache' };

/** POST /meta/oauth/token: called server-to-server by Meta's worker, so no browser session. */
export async function tokenEndpoint(request: Request, url: URL): Promise<Response> {
	const started = Date.now();
	const raw = await request.text();
	let params: URLSearchParams;
	if (/json/i.test(request.headers.get('content-type') ?? '')) {
		try {
			const obj = JSON.parse(raw) as Record<string, unknown>;
			params = new URLSearchParams(
				Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' ? v : ''])
			);
		} catch {
			params = new URLSearchParams();
		}
	} else {
		params = new URLSearchParams(raw);
	}

	const result = handleToken(request.headers.get('authorization'), params);
	if (result.sessionId) {
		logInbound(
			{ sessionId: result.sessionId, provider: 'meta' },
			'POST',
			`${url.origin}${url.pathname}`,
			result.status,
			Date.now() - started,
			raw,
			JSON.stringify(result.body)
		);
	} else {
		console.warn(`[meta] token endpoint ${result.status} ${String(result.body.error)}`);
	}
	return json(result.body, { status: result.status, headers: noStore });
}

// ------------------------------------------------------------------- revoke

/**
 * POST /meta/oauth/revoke. Meta sends `Authorization: Bearer <access token>` with a JSON body
 * (self-serve testing page); RFC 7009 clients send `token=` instead. Both are accepted. Unknown
 * tokens still return 200, as RFC 7009 requires.
 */
export async function revokeEndpoint(request: Request, url: URL): Promise<Response> {
	const started = Date.now();
	const raw = await request.text();
	const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
	const token = bearer ?? new URLSearchParams(raw).get('token') ?? '';

	const row = token
		? sql.get<{ grant_id: string }>('SELECT grant_id FROM meta_tokens WHERE hash = ?', hash(token))
		: undefined;
	const grant = row && grantRow(row.grant_id);
	if (grant) {
		sql.run(
			'UPDATE meta_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
			Date.now(),
			grant.id
		);
		logInbound(
			{ sessionId: grant.session_id, provider: 'meta' },
			'POST',
			`${url.origin}${url.pathname}`,
			200,
			Date.now() - started,
			raw || '(empty; token in Authorization header)',
			'{}'
		);
	}
	return json({}, { status: 200, headers: noStore });
}

// ------------------------------------------------------------ bearer (API)

export interface AuthedGrant {
	id: string;
	sessionId: string;
	clientId: string;
	scopes: string[];
}

export type BearerResult =
	| { ok: true; grant: AuthedGrant }
	| { ok: false; status: 401; error: 'invalid_token' | 'session_invalidated'; description: string };

/**
 * Authenticate an importer call. Error codes matter to Meta's worker (DTP generic importer):
 *   invalid_token       → refresh the access token and retry
 *   session_invalidated → stop for good; the refresh token must not be used again
 */
export function authenticateBearer(request: Request): BearerResult {
	const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
	if (!bearer)
		return { ok: false, status: 401, error: 'invalid_token', description: 'Missing bearer token' };

	const token = sql.get<{ grant_id: string; expires_at: number }>(
		'SELECT grant_id, expires_at FROM meta_tokens WHERE hash = ? AND kind = ?',
		hash(bearer),
		'access'
	);
	const grant = token && grantRow(token.grant_id);
	if (!token || !grant)
		return { ok: false, status: 401, error: 'invalid_token', description: 'Unknown access token' };
	if (grant.revoked_at || grant.expires_at < Date.now())
		return {
			ok: false,
			status: 401,
			error: 'session_invalidated',
			description: 'The user revoked this authorization'
		};
	if (token.expires_at < Date.now())
		return { ok: false, status: 401, error: 'invalid_token', description: 'Access token expired' };

	sql.run('UPDATE meta_grants SET last_used_at = ? WHERE id = ?', Date.now(), grant.id);
	return {
		ok: true,
		grant: {
			id: grant.id,
			sessionId: grant.session_id,
			clientId: grant.client_id,
			scopes: JSON.parse(grant.scopes_json) as string[]
		}
	};
}

// ---------------------------------------------------------- user-facing mgmt

export interface MetaGrantSummary {
	id: string;
	clientLabel: string;
	scopes: string[];
	createdAt: number;
	expiresAt: number;
	lastUsedAt: number | null;
	revokedAt: number | null;
	items: number;
}

/** The user's own view of who may push data into their session (their "connected app" list). */
export function listMetaGrants(sessionId: string): MetaGrantSummary[] {
	return sql
		.all<GrantRow & { created_at: number; last_used_at: number | null; items: number }>(
			`SELECT g.*, (SELECT COUNT(*) FROM meta_items i WHERE i.grant_id = g.id) AS items
			 FROM meta_grants g WHERE g.session_id = ? ORDER BY g.created_at DESC`,
			sessionId
		)
		.map((r) => ({
			id: r.id,
			clientLabel: findClient(r.client_id)?.label ?? r.client_id,
			scopes: JSON.parse(r.scopes_json) as string[],
			createdAt: r.created_at,
			expiresAt: r.expires_at,
			lastUsedAt: r.last_used_at,
			revokedAt: r.revoked_at,
			items: r.items
		}));
}

/** Revocation from our side. Meta's next call gets `session_invalidated`, which ends recurring jobs. */
export function revokeMetaGrant(sessionId: string, grantId: string) {
	sql.run(
		'UPDATE meta_grants SET revoked_at = ? WHERE id = ? AND session_id = ? AND revoked_at IS NULL',
		Date.now(),
		grantId,
		sessionId
	);
}
