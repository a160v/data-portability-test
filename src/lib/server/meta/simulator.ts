/**
 * A stand-in for Meta's Data Transfer Project worker, so the destination can be built and
 * debugged before Meta has approved anything (Meta only lets business members use an unlisted
 * destination, and testing needs a Meta engineer). It talks to this app's own endpoints over
 * real HTTP, exactly like Meta's servers will:
 *
 *   1. redirect the user to /meta/oauth/authorize          (the consent screen)
 *   2. POST /meta/oauth/token  authorization_code           (code → access + refresh token)
 *   3. POST /meta/oauth/token  refresh_token                (recurring transfers)
 *   4. POST /meta/dtp/<vertical> once per item              (the actual transfer)
 *   5. POST /meta/oauth/revoke                              (Meta cleans up after itself)
 *
 * It follows the Generic Importers README and schemas; Meta's real calls may differ in detail,
 * which is why it can't replace the end-to-end test with Meta's engineer.
 */
import { crc32, deflateSync } from 'node:zlib';
import { randomId } from '../crypto';
import { env } from '../env';
import { ALL_SCOPES, SIMULATOR_CLIENT_ID, simulatorRedirectUri, simulatorSecret } from './config';

export interface SimCall {
	at: number;
	label: string;
	method: string;
	url: string;
	status: number | null;
	request: string;
	response: string;
}

interface SimState {
	state?: string;
	code?: string;
	error?: string;
	accessToken?: string;
	refreshToken?: string;
	scope?: string;
	calls: SimCall[];
}

const g = globalThis as unknown as { __dpMetaSim?: Map<string, SimState> };
const store = (g.__dpMetaSim ??= new Map<string, SimState>());
const stateFor = (sessionId: string) => {
	let s = store.get(sessionId);
	if (!s) store.set(sessionId, (s = { calls: [] }));
	return s;
};

/** What the page may see: never the tokens themselves. */
export function simView(sessionId: string) {
	const s = stateFor(sessionId);
	return {
		hasCode: Boolean(s.code),
		hasAccessToken: Boolean(s.accessToken),
		hasRefreshToken: Boolean(s.refreshToken),
		scope: s.scope ?? '',
		error: s.error ?? '',
		calls: s.calls
	};
}

export const resetSim = (sessionId: string) => void store.delete(sessionId);

const mask = (v: string) => `${v.slice(0, 5)}…`;
const clip = (v: string, n = 1500) => (v.length > n ? `${v.slice(0, n)}…` : v);

async function call(
	s: SimState,
	label: string,
	url: string,
	init: { headers?: Record<string, string>; body?: Buffer | string; shown?: string }
) {
	const headers = init.headers ?? {};
	const shownHeaders = Object.entries(headers)
		.map(
			([k, v]) => `${k}: ${k.toLowerCase() === 'authorization' ? `Bearer ${mask(v.slice(7))}` : v}`
		)
		.join('\n');
	let status: number | null = null;
	let text: string;
	try {
		const res = await fetch(url, {
			method: 'POST',
			headers,
			body: init.body as unknown as BodyInit
		});
		status = res.status;
		text = await res.text();
	} catch (e) {
		text = String(e);
	}
	let body: unknown = null;
	try {
		body = JSON.parse(text);
	} catch {
		/* not JSON */
	}
	const shownResponse =
		body && typeof body === 'object'
			? JSON.stringify(
					body,
					(k, v: unknown) =>
						(k === 'access_token' || k === 'refresh_token') && typeof v === 'string' ? mask(v) : v,
					2
				)
			: text;
	s.calls.unshift({
		at: Date.now(),
		label,
		method: 'POST',
		url,
		status,
		request: clip(`${shownHeaders}\n\n${init.shown ?? String(init.body ?? '')}`),
		response: clip(shownResponse)
	});
	s.calls.length = Math.min(s.calls.length, 60);
	return { status, body: body as Record<string, unknown> | null };
}

// ---------------------------------------------------------------- 1. consent

export function startAuthorize(sessionId: string): string {
	const s = stateFor(sessionId);
	s.state = randomId(12);
	s.code = undefined;
	s.error = undefined;
	const u = new URLSearchParams({
		client_id: SIMULATOR_CLIENT_ID,
		redirect_uri: simulatorRedirectUri(),
		response_type: 'code',
		scope: ALL_SCOPES.join(' '),
		state: s.state
	});
	return `/meta/oauth/authorize?${u}`;
}

/** The consent screen redirected back to the simulator's redirect_uri. */
export function receiveCallback(sessionId: string, params: URLSearchParams) {
	const s = stateFor(sessionId);
	if (!s.state || params.get('state') !== s.state) {
		s.error = 'state mismatch: the redirect did not come from a flow started here';
		return;
	}
	s.state = undefined;
	const error = params.get('error');
	if (error)
		s.error = `${error}${params.get('error_description') ? `: ${params.get('error_description')}` : ''}`;
	else s.code = params.get('code') ?? undefined;
}

// --------------------------------------------------------------- 2./3. tokens

function readTokens(s: SimState, body: Record<string, unknown> | null) {
	if (typeof body?.access_token !== 'string') return;
	s.accessToken = body.access_token;
	// A refresh response may omit the refresh token: the old one keeps working.
	if (typeof body.refresh_token === 'string') s.refreshToken = body.refresh_token;
	if (typeof body.scope === 'string') s.scope = body.scope;
}

export async function exchangeCode(sessionId: string, origin: string) {
	const s = stateFor(sessionId);
	if (!s.code) return;
	const form = new URLSearchParams({
		grant_type: 'authorization_code',
		code: s.code,
		redirect_uri: simulatorRedirectUri(),
		client_id: SIMULATOR_CLIENT_ID,
		client_secret: simulatorSecret()
	});
	const { body } = await call(s, 'Exchange code for tokens', `${origin}/meta/oauth/token`, {
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: form.toString(),
		shown: `grant_type=authorization_code&code=${mask(s.code)}&redirect_uri=…&client_id=${SIMULATOR_CLIENT_ID}&client_secret=…`
	});
	s.code = undefined;
	readTokens(s, body);
}

export async function refreshTokens(sessionId: string, origin: string) {
	const s = stateFor(sessionId);
	if (!s.refreshToken) return false;
	const form = new URLSearchParams({
		grant_type: 'refresh_token',
		refresh_token: s.refreshToken,
		client_id: SIMULATOR_CLIENT_ID,
		client_secret: simulatorSecret()
	});
	const { status, body } = await call(s, 'Refresh the access token', `${origin}/meta/oauth/token`, {
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: form.toString(),
		shown: `grant_type=refresh_token&refresh_token=${mask(s.refreshToken)}&client_id=${SIMULATOR_CLIENT_ID}&client_secret=…`
	});
	readTokens(s, body);
	return status === 200;
}

export async function revokeToken(sessionId: string, origin: string) {
	const s = stateFor(sessionId);
	if (!s.accessToken) return;
	await call(s, 'Revoke the token', `${origin}/meta/oauth/revoke`, {
		headers: { 'content-type': 'application/json', authorization: `Bearer ${s.accessToken}` },
		body: '{}'
	});
}

// ------------------------------------------------------------------ 4. push

/** A solid-colour gradient PNG: valid image bytes without shipping binary fixtures. */
function png(size: number, [r, g, b]: [number, number, number]): Buffer {
	const rows = Buffer.alloc((size * 3 + 1) * size);
	for (let y = 0; y < size; y++) {
		rows[y * (size * 3 + 1)] = 0; // filter: none
		for (let x = 0; x < size; x++) {
			const t = (x + y) / (2 * size);
			const o = y * (size * 3 + 1) + 1 + x * 3;
			rows[o] = Math.round(r * (0.4 + 0.6 * t));
			rows[o + 1] = Math.round(g * (0.4 + 0.6 * t));
			rows[o + 2] = Math.round(b * (0.4 + 0.6 * t));
		}
	}
	const chunk = (type: string, data: Buffer) => {
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(body));
		return Buffer.concat([len, body, crc]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(size, 0);
	ihdr.writeUInt32BE(size, 4);
	ihdr[8] = 8; // bit depth
	ihdr[9] = 2; // truecolour
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', ihdr),
		chunk('IDAT', deflateSync(rows)),
		chunk('IEND', Buffer.alloc(0))
	]);
}

const envelope = (payload: Record<string, unknown>) => ({
	'@type': 'GenericPayload',
	schemaSource: 'meta-simulator',
	apiVersion: '0.1.0',
	payload
});

interface Outgoing {
	label: string;
	path: string;
	json?: Record<string, unknown>;
	file?: { meta: Record<string, unknown>; bytes: Buffer; mime: string };
}

function samples(): Outgoing[] {
	const now = Date.now();
	const iso = (daysAgo: number) => new Date(now - daysAgo * 864e5).toISOString();
	const actor = {
		'@type': 'SocialActivityActor',
		id: '321',
		name: 'Sam Simulated',
		url: 'https://example.org/actor/321'
	};
	const meta = { '@type': 'SocialActivityMetadata', actor };
	return [
		{
			label: 'Album',
			path: '/meta/dtp/media',
			json: {
				'@type': 'Album',
				id: 'sim-album-1',
				name: 'Summer in Lisbon',
				description: 'Three photos'
			}
		},
		...(
			[
				['beach.png', [60, 150, 220]],
				['tram.png', [230, 170, 40]],
				['sunset.png', [220, 90, 90]]
			] as const
		).map(([name, rgb]): Outgoing => ({
			label: `Photo ${name}`,
			path: '/meta/dtp/media',
			file: {
				meta: {
					'@type': 'Photo',
					albumId: 'sim-album-1',
					name,
					description: `Simulated ${name}`,
					uploadedTime: iso(30)
				},
				bytes: png(96, [...rgb]),
				mime: 'image/png'
			}
		})),
		// Three shapes of the same thing, because the README and the schema disagree.
		{
			label: 'Post (published as epoch seconds, number)',
			// The README prefixes /import; the schemas section doesn't. Both must work.
			path: '/meta/dtp/import/social-posts',
			json: {
				'@type': 'SocialActivityData',
				metadata: meta,
				activity: {
					'@type': 'SocialActivityModel',
					id: 'sim-post-1',
					published: now / 1000 - 5 * 86400,
					type: 'NOTE',
					title: 'Hello world!',
					content: 'First post, moved with the Data Transfer Project.',
					url: 'https://example.org/post/1'
				}
			}
		},
		{
			label: 'Post (published as ISO date, with location)',
			path: '/meta/dtp/social-posts',
			json: {
				'@type': 'SocialActivity',
				metadata: meta,
				activity: {
					'@type': 'SocialActivityModel',
					id: 'sim-post-2',
					published: iso(3),
					type: 'CHECKIN',
					content: 'Coffee break at the workshop',
					location: {
						'@type': 'SocialActivityLocation',
						name: 'Brussels',
						latitude: 50.85,
						longitude: 4.35
					}
				}
			}
		},
		{
			label: 'Post (published as epoch string, with attachment)',
			path: '/meta/dtp/social-posts',
			json: {
				'@type': 'SocialActivity',
				metadata: meta,
				activity: {
					'@type': 'SocialActivityModel',
					id: 'sim-post-3',
					published: String(now / 1000 - 86400),
					type: 'POST',
					title: 'Link of the day',
					content: 'Reading about DMA Art. 6(9).',
					attachments: [
						{
							'@type': 'SocialActivityAttachment',
							type: 'LINK',
							name: 'DMA portal',
							url: 'https://digital-markets-act.ec.europa.eu/'
						}
					]
				}
			}
		},
		{ label: 'Folder', path: '/meta/dtp/blobs', json: { '@type': 'Folder', path: '/instagram' } },
		{
			label: 'Archive file posts_1.json',
			path: '/meta/dtp/blobs',
			file: {
				meta: { '@type': 'File', name: 'posts_1.json', folder: '/instagram', dateModified: iso(1) },
				bytes: Buffer.from(
					JSON.stringify([{ id: 'sim-post-1', caption: 'Hello world!' }], null, 2)
				),
				mime: 'application/json'
			}
		},
		{
			label: 'Archive file profile.html',
			path: '/meta/dtp/blobs',
			file: {
				meta: { '@type': 'File', name: 'profile.html', folder: '/instagram', dateModified: iso(1) },
				bytes: Buffer.from('<h1>Sam Simulated</h1>'),
				mime: 'text/html'
			}
		},
		{
			label: 'Calendar',
			path: '/meta/dtp/calendar',
			json: {
				'@type': 'Calendar',
				id: 'sim-cal',
				name: 'Facebook events',
				description: 'Events you responded to'
			}
		},
		{
			label: 'Calendar event',
			path: '/meta/dtp/calendar',
			json: {
				'@type': 'CalendarEvent',
				calendarId: 'sim-cal',
				title: 'Data portability workshop',
				notes: 'Bring a laptop.',
				location: 'Brussels',
				startTime: {
					'@type': 'CalendarEventModel$CalendarEventTime',
					dateOnly: false,
					dateTime: iso(-14)
				},
				endTime: {
					'@type': 'CalendarEventModel$CalendarEventTime',
					dateOnly: false,
					dateTime: iso(-14 + 0.25)
				}
			}
		}
	];
}

function multipartRelated(meta: unknown, bytes: Buffer, mime: string) {
	const boundary = `dtp-${randomId(9)}`;
	const head = Buffer.from(
		`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`
	);
	return {
		contentType: `multipart/related; boundary=${boundary}`,
		body: Buffer.concat([head, bytes, Buffer.from(`\r\n--${boundary}--\r\n`)])
	};
}

/**
 * Push the sample data like the DTP worker does: one POST per item, in order, containers first.
 * Reacts to errors the way the worker's docs say it does: refresh on `invalid_token`, stop on
 * `session_invalidated` or `destination_full`.
 */
export async function pushSamples(sessionId: string, origin: string) {
	const s = stateFor(sessionId);
	if (!s.accessToken) return;

	for (const item of samples()) {
		for (let attempt = 0; attempt < 2; attempt++) {
			let headers: Record<string, string>;
			let body: Buffer | string;
			let shown: string | undefined;
			if (item.file) {
				const mp = multipartRelated(envelope(item.file.meta), item.file.bytes, item.file.mime);
				headers = { 'content-type': mp.contentType };
				body = mp.body;
				shown = `multipart/related\n--boundary\nContent-Type: application/json\n\n${JSON.stringify(envelope(item.file.meta), null, 2)}\n--boundary\nContent-Type: ${item.file.mime}\n\n<${item.file.bytes.length} bytes>`;
			} else {
				headers = { 'content-type': 'application/json' };
				body = JSON.stringify(envelope(item.json ?? {}));
				shown = JSON.stringify(envelope(item.json ?? {}), null, 2);
			}
			headers.authorization = `Bearer ${s.accessToken}`;
			const { status, body: res } = await call(s, `Push: ${item.label}`, `${origin}${item.path}`, {
				headers,
				body,
				shown
			});
			if (status === 401 && res?.error === 'invalid_token' && attempt === 0) {
				if (await refreshTokens(sessionId, origin)) continue; // retry this item once
			}
			if (status === 401 && res?.error === 'session_invalidated') return;
			if (status === 413 && res?.error === 'destination_full') return;
			break;
		}
	}
}

export const simulatorAvailable = () => env.meta.simulator;
