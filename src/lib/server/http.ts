import { createWriteStream, rmSync } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { env } from './env';
import { sql } from './db';

export interface HttpCtx {
	sessionId: string | null;
	provider: string;
}

/** A provider API call that returned a non-2xx response. Keeps the parsed body so the UI can show it. */
export class ProviderHttpError extends Error {
	constructor(
		public status: number,
		public body: unknown,
		public url: string
	) {
		const msg =
			(body as { error?: { message?: string; status?: string } })?.error?.message ??
			(body as { error_description?: string })?.error_description ??
			`HTTP ${status}`;
		super(msg);
	}

	/** Google-style `error.status` / `error.details[].reason`, e.g. RESOURCE_EXHAUSTED_TIME_BASED. */
	get reason(): string | undefined {
		const e = (this.body as { error?: { status?: string; details?: { reason?: string }[] } })
			?.error;
		return e?.details?.find((d) => d.reason)?.reason ?? e?.status;
	}
}

const SECRET_KEYS =
	/^(access_token|refresh_token|id_token|code|code_verifier|client_secret|token)$/i;

function redactUrl(url: string): string {
	try {
		const u = new URL(url);
		for (const k of [...u.searchParams.keys()]) {
			// Signed download URLs carry credentials in the query string: never log them in full.
			if (SECRET_KEYS.test(k) || /sig|signature|credential|token/i.test(k))
				u.searchParams.set(k, '…');
		}
		return u.toString();
	} catch {
		return url;
	}
}

function redactBody(text: string | undefined | null): string | null {
	if (!text) return null;
	try {
		const parsed: unknown = JSON.parse(text);
		return JSON.stringify(
			parsed,
			(k, v: unknown) => (SECRET_KEYS.test(k) && typeof v === 'string' ? `${v.slice(0, 4)}…` : v),
			2
		);
	} catch {
		const params = new URLSearchParams(text);
		if ([...params.keys()].length > 1) {
			for (const k of [...params.keys()]) if (SECRET_KEYS.test(k)) params.set(k, '…');
			return params.toString();
		}
		return text.length > 4000 ? `${text.slice(0, 4000)}…` : text;
	}
}

const MAX_LOGGED = 8000;
const clip = (s: string | null) =>
	s && s.length > MAX_LOGGED ? `${s.slice(0, MAX_LOGGED)}… (${s.length} chars)` : s;

function log(
	ctx: HttpCtx,
	method: string,
	url: string,
	status: number | null,
	ms: number,
	req: string | null,
	res: string | null,
	direction: 'in' | 'out' = 'out'
) {
	if (!env.inspector) return;
	sql.run(
		'INSERT INTO http_log (session_id, at, provider, method, url, status, ms, request, response, direction) VALUES (?,?,?,?,?,?,?,?,?,?)',
		ctx.sessionId,
		Date.now(),
		ctx.provider,
		method,
		redactUrl(url),
		status,
		ms,
		clip(redactBody(req)),
		clip(redactBody(res)),
		direction
	);
}

/**
 * A call WE received (Meta hitting our token or importer endpoints), shown in the inspector next
 * to the calls we make. Only logged once the caller is tied to a session; anything before that
 * (bad token, unknown client) must not land in any user's log.
 */
export function logInbound(
	ctx: HttpCtx & { sessionId: string },
	method: string,
	url: string,
	status: number,
	ms: number,
	req: string | null,
	res: string | null
) {
	log(ctx, method, url, status, ms, req, res, 'in');
}

/**
 * The redirect to a provider's consent screen is a browser navigation, not a fetch, so it would
 * never show up in the inspector. Log it, because "what exactly did we send Google?" is the first
 * question when the consent screen shows an error. State and PKCE challenge are masked.
 */
export function logConsentRequest(ctx: HttpCtx, authorizeUrl: URL) {
	const u = new URL(authorizeUrl);
	const params: Record<string, string> = {};
	for (const [k, v] of u.searchParams)
		params[k] = k === 'state' || k === 'code_challenge' ? '…' : v;
	for (const k of ['state', 'code_challenge'])
		if (u.searchParams.has(k)) u.searchParams.set(k, '…');
	log(ctx, 'GET', u.toString(), 303, 0, null, JSON.stringify(params, null, 2));
}

/** JSON (or form-encoded) API call with logging for the inspector. Throws ProviderHttpError on non-2xx. */
export async function apiFetch<T>(
	ctx: HttpCtx,
	url: string,
	init: { method?: string; token?: string; json?: unknown; form?: Record<string, string> } = {}
): Promise<T> {
	const method = init.method ?? (init.json !== undefined || init.form ? 'POST' : 'GET');
	const headers: Record<string, string> = { accept: 'application/json' };
	let body: string | undefined;
	if (init.token) headers.authorization = `Bearer ${init.token}`;
	if (init.form) {
		headers['content-type'] = 'application/x-www-form-urlencoded';
		body = new URLSearchParams(init.form).toString();
	} else if (init.json !== undefined) {
		headers['content-type'] = 'application/json';
		body = JSON.stringify(init.json);
	}

	const started = Date.now();
	let res: Response;
	try {
		res = await fetch(url, { method, headers, body });
	} catch (e) {
		log(ctx, method, url, null, Date.now() - started, body ?? null, String(e));
		throw e;
	}
	const text = await res.text();
	log(ctx, method, url, res.status, Date.now() - started, body ?? null, text);

	let parsed: unknown;
	try {
		parsed = text ? JSON.parse(text) : {};
	} catch {
		parsed = text;
	}
	if (!res.ok) throw new ProviderHttpError(res.status, parsed, url);
	return parsed as T;
}

/**
 * Binary download (archive files from signed URLs), as a stream: a Google archive of YouTube
 * videos is gigabytes and must never be held in memory. Logged without the body.
 */
export async function openDownload(ctx: HttpCtx, url: string): Promise<Response> {
	const started = Date.now();
	const res = await fetch(url);
	log(
		ctx,
		'GET',
		url,
		res.status,
		Date.now() - started,
		null,
		res.ok ? `<${res.headers.get('content-length') ?? '?'} bytes>` : await res.clone().text()
	);
	if (!res.ok) throw new ProviderHttpError(res.status, await res.text(), url);
	return res;
}

/** Download to a file on disk, refusing anything larger than maxBytes. Returns the size written. */
export async function downloadToFile(
	ctx: HttpCtx,
	url: string,
	path: string,
	maxBytes: number
): Promise<number> {
	const res = await openDownload(ctx, url);
	const declared = Number(res.headers.get('content-length'));
	if (declared > maxBytes) {
		await res.body?.cancel();
		throw new Error(
			`This export is ${Math.round(declared / 1048576)} MB, over the ${Math.round(maxBytes / 1048576)} MB limit (MAX_ARCHIVE_MB).`
		);
	}
	if (!res.body) throw new Error('The download had no body');
	let size = 0;
	const limit = new Transform({
		transform(chunk: Buffer, _enc, cb) {
			size += chunk.length;
			// content-length can be missing or wrong: count what really arrives.
			if (size > maxBytes)
				cb(
					new Error(
						`The download passed the ${Math.round(maxBytes / 1048576)} MB limit (MAX_ARCHIVE_MB).`
					)
				);
			else cb(null, chunk);
		}
	});
	try {
		await pipeline(
			Readable.fromWeb(res.body as import('node:stream/web').ReadableStream),
			limit,
			createWriteStream(path)
		);
	} catch (e) {
		rmSync(path, { force: true }); // never leave a half-written archive behind
		throw e;
	}
	return size;
}
