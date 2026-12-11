/**
 * The importer API Meta's transfer worker calls: the Data Transfer Project "Generic Importers"
 * contract (a Universal Adapter).
 *
 *   POST {adapter endpoint}/media | /blobs | /calendar | /social-posts      one POST per item
 *   Authorization: Bearer <access token from /meta/oauth/token>
 *
 *   JSON items:   Content-Type: application/json
 *                 { "@type": "GenericPayload", "schemaSource", "apiVersion", "payload": {…} }
 *   File items:   Content-Type: multipart/related; boundary=…
 *                 part 1 = that same JSON envelope, part 2 = the raw bytes (own Content-Type)
 *
 * Responses the worker acts on: any 2xx = stored; other 4xx = this item is rejected; 5xx/429 =
 * retry with backoff; 413 {"error":"destination_full"} = pause the whole job;
 * 401 {"error":"invalid_token"} = refresh and retry; 401 {"error":"session_invalidated"} = stop.
 *
 * Reference: https://github.com/dtinit/data-transfer-project/blob/master/extensions/data-transfer/portability-data-transfer-generic/README.md
 * The README and the JSON schemas disagree in places (paths with/without /import, payload @type
 * "SocialActivity" vs "SocialActivityData"), so this importer is liberal in what it accepts.
 */
import { createHash } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { randomId } from '../crypto';
import { env } from '../env';
import { logInbound } from '../http';
import { VERTICALS, VERTICAL_IDS, type Vertical } from './config';
import { MultipartError, parseMultipartRelated } from './multipart';
import { authenticateBearer } from './oauth';
import { findDuplicate, saveItem, usedBytes } from './store';

class ImportError extends Error {
	constructor(
		public status: number,
		public code: string,
		description: string
	) {
		super(description);
	}
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A string field, accepting numbers too (ids are strings in the schema but sent as numbers by some exporters). */
const text = (v: unknown): string =>
	typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const bad = (description: string) => new ImportError(400, 'invalid_payload', description);

/** "/import/media", "media/" and "media" all mean the media endpoint. */
function verticalFor(path: string): Vertical | null {
	const last = path.replace(/^\/+|\/+$/g, '').replace(/^import\//, '');
	return VERTICAL_IDS.find((v) => v === last) ?? null;
}

interface Described {
	type: string;
	name: string;
	dedupKey: string;
}

/** Check the payload against the vertical's schema and work out a display name and dedup key. */
function describe(
	vertical: Vertical,
	payload: Obj,
	file: { bytes: Buffer; mime: string } | undefined
): Described {
	const type = text(payload['@type']) || 'Unknown';

	switch (vertical) {
		case 'media': {
			if (file) {
				const name = text(payload.name);
				if (!name) throw bad('Photo/Video needs a "name"');
				const album = text(payload.albumId);
				return { type, name, dedupKey: `media:${album}:${name}:${sha(file.bytes)}` };
			}
			if (type !== 'Album')
				throw bad(`${type} needs its bytes: send multipart/related (JSON part, then the file)`);
			const id = text(payload.id);
			const name = text(payload.name);
			if (!id || !name) throw bad('Album needs "id" and "name"');
			return { type, name, dedupKey: `album:${id}` };
		}

		case 'blobs': {
			if (file) {
				// README example: BlobbyFileData{document:{name}}. Schema: File{name, folder}.
				const doc = isObj(payload.document) ? payload.document : {};
				const name = text(payload.name) || text(doc.name);
				if (!name) throw bad('File needs a "name"');
				const folder = text(payload.folder);
				return { type, name, dedupKey: `blob:${folder}:${name}:${sha(file.bytes)}` };
			}
			const path = text(payload.path);
			if (type !== 'Folder' || !path)
				throw bad('Without a file part, /blobs takes a Folder with a "path"');
			return { type, name: path, dedupKey: `folder:${path}` };
		}

		case 'calendar': {
			if (type === 'Calendar') {
				const id = text(payload.id);
				const name = text(payload.name);
				if (!id || !name) throw bad('Calendar needs "id" and "name"');
				return { type, name, dedupKey: `calendar:${id}` };
			}
			if (type === 'CalendarEvent') {
				const calendarId = text(payload.calendarId);
				const title = text(payload.title);
				if (!calendarId || !title) throw bad('CalendarEvent needs "calendarId" and "title"');
				return {
					type,
					name: title,
					dedupKey: `event:${calendarId}:${sha(JSON.stringify(payload))}`
				};
			}
			throw bad(`Unknown calendar @type "${type}" (expected Calendar or CalendarEvent)`);
		}

		case 'social-posts': {
			const activity = payload.activity;
			if (!isObj(activity)) throw bad('Social post needs an "activity" object');
			const id = text(activity.id);
			const content = text(activity.content);
			if (!id || !content) throw bad('SocialActivityModel needs "id" and "content"');
			const title = text(activity.title);
			return {
				// Schema says "SocialActivity", the README example "SocialActivityData".
				type,
				name: (title || content).slice(0, 120),
				dedupKey: `post:${id}`
			};
		}
	}
}

const fail = (e: ImportError) =>
	json({ error: e.code, error_description: e.message }, { status: e.status });

/** POST /meta/dtp/<vertical> */
export async function handleImport(request: Request, url: URL, path: string): Promise<Response> {
	const started = Date.now();
	const vertical = verticalFor(path);
	if (!vertical) {
		return json(
			{
				error: 'unknown_endpoint',
				error_description: `Use one of: ${VERTICAL_IDS.map((v) => `/${v}`).join(', ')}`
			},
			{ status: 404 }
		);
	}

	const auth = authenticateBearer(request);
	if (!auth.ok) {
		// Not tied to a session yet, so it goes to the server log, never to a user's inspector.
		console.warn(`[meta] ${auth.status} ${auth.error} POST ${url.pathname}`);
		return json(
			{ error: auth.error, error_description: auth.description },
			{
				status: auth.status,
				headers: {
					'www-authenticate': `Bearer realm="meta-import", error="${auth.error}"`,
					'cache-control': 'no-store'
				}
			}
		);
	}
	const { grant } = auth;

	// What gets logged for the inspector (filled in as we learn more).
	let logged: unknown = '(body not read)';
	let response: Response;
	try {
		if (!grant.scopes.includes(VERTICALS[vertical].scope))
			throw new ImportError(
				403,
				'insufficient_scope',
				`The user did not grant ${VERTICALS[vertical].scope}`
			);

		const declared = Number(request.headers.get('content-length'));
		if (Number.isFinite(declared) && declared > env.meta.maxItemBytes + 65_536)
			throw new ImportError(413, 'item_too_large', 'Item is larger than this destination accepts');

		const contentType = request.headers.get('content-type') ?? '';
		let envelope: unknown;
		let file: { bytes: Buffer; mime: string } | undefined;
		let jsonBytes = 0;

		if (/^multipart\/related/i.test(contentType)) {
			const body = Buffer.from(await request.arrayBuffer());
			if (body.length > env.meta.maxItemBytes + 65_536)
				throw new ImportError(
					413,
					'item_too_large',
					'Item is larger than this destination accepts'
				);
			const parts = parseMultipartRelated(contentType, body);
			if (parts.length < 2) throw bad('multipart/related needs a JSON part and then a file part');
			try {
				envelope = JSON.parse(parts[0].body.toString('utf8'));
			} catch {
				throw bad('First multipart part is not valid JSON');
			}
			file = {
				bytes: Buffer.from(parts[1].body),
				mime: (parts[1].headers['content-type'] ?? 'application/octet-stream')
					.split(';')[0]
					.trim()
					.toLowerCase()
			};
			logged = {
				multipart: { contentType, bytes: body.length },
				metadata: envelope,
				file: { mime: file.mime, bytes: file.bytes.length }
			};
		} else if (/^application\/json/i.test(contentType)) {
			const raw = await request.text();
			jsonBytes = Buffer.byteLength(raw);
			try {
				envelope = JSON.parse(raw);
			} catch {
				logged = raw;
				throw bad('Body is not valid JSON');
			}
			logged = envelope;
		} else {
			throw new ImportError(
				415,
				'unsupported_media_type',
				'Send application/json or multipart/related'
			);
		}

		if (!isObj(envelope) || !isObj(envelope.payload))
			throw bad('Expected {"@type":"GenericPayload", …, "payload":{…}}');

		const item = describe(vertical, envelope.payload, file);

		// Idempotent: recurring transfers and worker retries re-send the same items.
		const existing = findDuplicate(grant.sessionId, item.dedupKey);
		if (existing) {
			response = json({ id: existing, status: 'duplicate' }, { status: 200 });
		} else {
			const incoming = file?.bytes.length ?? jsonBytes;
			if (usedBytes(grant.sessionId) + incoming > env.meta.quotaBytes)
				// The worker pauses the whole job on this exact error code.
				throw new ImportError(413, 'destination_full', 'Storage quota for this session is used up');
			const id = randomId(12);
			saveItem({
				id,
				sessionId: grant.sessionId,
				grantId: grant.id,
				vertical,
				type: item.type,
				name: item.name.slice(0, 300),
				dedupKey: item.dedupKey,
				meta: envelope,
				jsonBytes,
				file
			});
			response = json({ id, status: 'created' }, { status: 201 });
		}
	} catch (e) {
		if (e instanceof ImportError) response = fail(e);
		else if (e instanceof MultipartError) response = fail(bad(e.message));
		else {
			console.error('[meta] importer error', e);
			response = json(
				{ error: 'server_error', error_description: 'Unexpected error, safe to retry' },
				{ status: 500 }
			);
		}
	}

	logInbound(
		{ sessionId: grant.sessionId, provider: 'meta' },
		'POST',
		`${url.origin}${url.pathname}`,
		response.status,
		Date.now() - started,
		typeof logged === 'string' ? logged : JSON.stringify(logged),
		await response.clone().text()
	);
	response.headers.set('cache-control', 'no-store');
	return response;
}
