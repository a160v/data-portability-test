import type { ChirpKind, Meta } from './store';

/**
 * Google Data Portability archive → Chirp content. Pure functions over the entries of a ZIP
 * (name → bytes): no I/O, no SvelteKit, so they can be tested on their own.
 *
 * Google documents the FIELDS of each exported object
 * (https://developers.google.com/data-portability/schema-reference/youtube) but not the file
 * names and folders inside the ZIP. So files are recognised by their CSV column headers, never
 * by path, and a group whose file is not found reports that instead of guessing.
 *
 * An archive is untrusted input: text is length-capped and stripped of control characters, links
 * must be http(s), pictures must really be PNG/JPEG/GIF/WebP (checked by magic bytes, not by name;
 * SVG is refused because it can carry script), and ids are never used as file names.
 */

export interface DraftItem {
	kind: ChirpKind;
	sourceKey: string;
	title?: string;
	body?: string;
	url?: string;
	time?: string;
	meta?: Meta;
	image?: { bytes: Uint8Array; mime: string };
}

export interface DraftProfile {
	name: string;
	handle: string;
	bio: string;
	country: string | null;
}

export interface MappingResult {
	items: DraftItem[];
	profile: DraftProfile | null;
	/** Rows that could not be turned into anything (empty text, no id, …). */
	skipped: number;
	/** Plain-language remarks for the review screen. */
	notes: string[];
}

export const LIMITS = {
	text: 4000,
	title: 300,
	url: 500,
	bio: 280,
	/** Per group. A watch history can run to hundreds of thousands of rows. */
	items: 5000,
	/** Per activity kind (watch, search): the most recent ones are kept. */
	activityPerKind: 1000,
	/** One item's details: how many labels, how long a value, how many values in a list. */
	metaKeys: 60,
	metaValue: 1000,
	metaList: 50,
	image: 10 * 1024 * 1024
} as const;

// ---------- small helpers ----------

const decoder = new TextDecoder('utf-8');
const decode = (b: Uint8Array) => decoder.decode(b).replace(/^\uFEFF/, '');
const ext = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
const base = (name: string) => name.split('/').pop() ?? name;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export const clamp = (s: string, max: number) => s.replace(CONTROL, '').trim().slice(0, max);

/** http(s) only: no javascript:, data: or file: links from an archive. */
export function safeUrl(raw: string | undefined | null): string | undefined {
	if (!raw) return undefined;
	try {
		const u = new URL(raw.trim());
		return u.protocol === 'https:' || u.protocol === 'http:'
			? u.href.slice(0, LIMITS.url)
			: undefined;
	} catch {
		return undefined;
	}
}

export function iso(raw: string | undefined | null): string | undefined {
	if (!raw) return undefined;
	const t = Date.parse(raw.trim());
	return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const youtube = (path: string, id: string) =>
	ID.test(id) ? `https://www.youtube.com/${path}${id}` : undefined;

/** Picture type from the first bytes. Anything else (SVG, HTML, …) is not a picture to Chirp. */
export function sniffImage(b: Uint8Array): string | null {
	if (b.length < 12 || b.length > LIMITS.image) return null;
	if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
	if (
		b[0] === 0x52 &&
		b[1] === 0x49 &&
		b[2] === 0x46 &&
		b[3] === 0x46 && // RIFF
		b[8] === 0x57 &&
		b[9] === 0x45 &&
		b[10] === 0x42 &&
		b[11] === 0x50 // WEBP
	)
		return 'image/webp';
	return null;
}

// ---------- CSV ----------

/** RFC 4180: quoted cells may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	const endRow = () => {
		row.push(cell);
		cell = '';
		if (row.length > 1 || row[0] !== '') rows.push(row);
		row = [];
	};
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c !== '"') cell += c;
			else if (text[i + 1] === '"') {
				cell += '"';
				i++;
			} else quoted = false;
		} else if (c === '"' && cell === '') quoted = true;
		else if (c === ',') {
			row.push(cell);
			cell = '';
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			endRow();
		} else cell += c;
	}
	if (cell !== '' || row.length) endRow();
	return rows;
}

/** Header names compared case- and punctuation-insensitively: "Channel Title" = "channel_title". */
const norm = (h: string) =>
	h
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

/** One row: normalised header → the values of every column with that header (columns can repeat). */
type Row = Record<string, string[]>;
interface Table {
	header: string[];
	/** normalised header → the header as Google wrote it, for showing to people */
	labels: Record<string, string>;
	rows: Row[];
}

export function toTable(text: string): Table | null {
	const grid = parseCsv(text);
	if (!grid.length) return null;
	const header = grid[0].map(norm);
	const labels: Record<string, string> = {};
	grid[0].forEach((h, i) => {
		if (header[i]) labels[header[i]] ??= clamp(h, 80);
	});
	const rows = grid.slice(1).map((cells) => {
		const r: Row = {};
		header.forEach((h, i) => {
			if (h) (r[h] ??= []).push(cells[i] ?? '');
		});
		return r;
	});
	return { header, labels, rows };
}

const get = (r: Row, name: string) => (r[name] ?? []).find((v) => v.trim() !== '')?.trim() ?? '';

/** Text that Google splits into segments: a JSON cell, or one cell per segment. */
function textOf(r: Row, name: string): string {
	return clamp((r[name] ?? []).map(textFromCell).join(''), LIMITS.text);
}

/** `{"text":"Hi"}`, `[{"text":"Hi "},{"text":"there"}]` or plain `Hi`. */
export function textFromCell(raw: string): string {
	const v = raw.trim();
	if (v.startsWith('{') || v.startsWith('[')) {
		try {
			return textFromJson(JSON.parse(v));
		} catch {
			/* plain text that happens to start with a bracket */
		}
	}
	return raw;
}

function textFromJson(j: unknown): string {
	if (typeof j === 'string') return j;
	if (Array.isArray(j)) return j.map(textFromJson).join('');
	if (j && typeof j === 'object') {
		const o = j as Record<string, unknown>;
		if (typeof o.text === 'string') return o.text;
		if (Array.isArray(o.segments)) return textFromJson(o.segments);
	}
	return '';
}

type Entries = Record<string, Uint8Array>;

/** Every CSV in the archive whose header satisfies `test`. */
function tablesWith(entries: Entries, test: (header: string[]) => boolean): Table[] {
	const out: Table[] = [];
	for (const [name, bytes] of Object.entries(entries)) {
		if (ext(name) !== 'csv') continue;
		const t = toTable(decode(bytes));
		if (t && test(t.header)) out.push(t);
	}
	return out;
}

const empty = (note?: string): MappingResult => ({
	items: [],
	profile: null,
	skipped: 0,
	notes: note ? [note] : []
});

function finish(items: DraftItem[], skipped: number, notes: string[]): MappingResult {
	if (items.length > LIMITS.items) {
		notes.push(`Kept the first ${LIMITS.items} of ${items.length} items.`);
		items = items.slice(0, LIMITS.items);
	}
	return { items, profile: null, skipped, notes };
}

// ---------- youtube.subscriptions → people you follow ----------

function mapSubscriptions(entries: Entries): MappingResult {
	const tables = tablesWith(
		entries,
		(h) => h.includes('channel id') && (h.includes('channel title') || h.includes('channel url'))
	);
	if (!tables.length) return empty('No subscriptions file found in this archive.');
	const items: DraftItem[] = [];
	let skipped = 0;
	for (const t of tables)
		for (const r of t.rows) {
			const id = get(r, 'channel id');
			const title = clamp(get(r, 'channel title'), LIMITS.title);
			if (!id && !title) {
				skipped++;
				continue;
			}
			items.push({
				kind: 'following',
				sourceKey: `yt:sub:${id || title}`,
				title: title || id,
				body: id,
				url: safeUrl(get(r, 'channel url')) ?? youtube('channel/', id)
			});
		}
	return finish(items, skipped, []);
}

// ---------- youtube.comments → comments ----------

function mapComments(entries: Entries): MappingResult {
	const tables = tablesWith(entries, (h) => h.includes('comment id') && h.includes('comment text'));
	if (!tables.length) return empty('No comments file found in this archive.');
	const items: DraftItem[] = [];
	let skipped = 0;
	for (const t of tables)
		for (const r of t.rows) {
			const id = get(r, 'comment id');
			const text = textOf(r, 'comment text');
			if (!id || !text) {
				skipped++;
				continue;
			}
			const video = get(r, 'video id');
			const post = get(r, 'post id');
			const playlist = get(r, 'playlist id');
			const reply = get(r, 'parent comment id') ? 'a reply ' : 'a comment ';
			let title = `${reply}on YouTube`;
			let url: string | undefined;
			if (video && ID.test(video) && ID.test(id)) {
				title = `${reply}on a YouTube video`;
				url = `https://www.youtube.com/watch?v=${video}&lc=${id}`;
			} else if (post) {
				title = `${reply}on a YouTube post`;
				url = youtube('post/', post);
			} else if (playlist) {
				title = `${reply}on a YouTube playlist`;
				url = youtube('playlist?list=', playlist);
			}
			items.push({
				kind: 'comment',
				sourceKey: `yt:comment:${id}`,
				title,
				body: text,
				url,
				time: iso(get(r, 'comment create timestamp'))
			});
		}
	return finish(items, skipped, []);
}

// ---------- youtube.posts → posts (with pictures) ----------

function mapPosts(entries: Entries): MappingResult {
	const tables = tablesWith(entries, (h) => h.includes('post id') && h.includes('post text'));
	if (!tables.length) return empty('No posts file found in this archive.');

	// Pictures by file name without extension: the CSV names them ("Image Name"), the folder is unknown.
	const pictures = new Map<string, { bytes: Uint8Array; mime: string }>();
	for (const [name, bytes] of Object.entries(entries)) {
		const mime = sniffImage(bytes);
		if (mime) pictures.set(base(name).replace(/\.[^.]+$/, ''), { bytes, mime });
	}

	const items: DraftItem[] = [];
	let skipped = 0;
	let withPicture = 0;
	for (const t of tables)
		for (const r of t.rows) {
			const id = get(r, 'post id');
			let body = textOf(r, 'post text');
			const sharedVideo = get(r, 'shared video id');
			const image = pictures.get(get(r, 'image name'));
			if (!body && sharedVideo) body = 'Shared a video';
			if (!id || (!body && !image)) {
				skipped++;
				continue;
			}
			if (image) withPicture++;
			items.push({
				kind: 'post',
				sourceKey: `yt:post:${id}`,
				body,
				url: (sharedVideo && youtube('watch?v=', sharedVideo)) || youtube('post/', id),
				time: iso(get(r, 'post create timestamp') || get(r, 'post publish timestamp')),
				image
			});
		}
	const notes: string[] = [];
	if (items.length && !withPicture)
		notes.push('No pictures were found in this archive, so these posts come in as text.');
	return finish(items, skipped, notes);
}

// ---------- youtube.channel → profile ----------

/** "Zoë's Bakery!" → "@zoesbakery" */
export function toHandle(name: string) {
	const slug = name
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '')
		.slice(0, 20);
	return `@${slug || 'you'}`;
}

function mapChannel(entries: Entries): MappingResult {
	const tables = tablesWith(
		entries,
		(h) => h.includes('channel id') && h.includes('title') && h.includes('description')
	);
	const row = tables.flatMap((t) => t.rows).find((r) => get(r, 'title'));
	if (!row) return empty('No channel file found in this archive.');
	const name = clamp(get(row, 'title'), 60);
	const country = get(row, 'country').toUpperCase();
	return {
		items: [],
		skipped: 0,
		notes: [],
		profile: {
			name,
			handle: toHandle(name),
			bio: clamp(get(row, 'description'), LIMITS.bio),
			country: /^[A-Z]{2}$/.test(country) ? country : null
		}
	};
}

// ---------- myactivity.youtube → watch history and searches ----------

interface ActivityRecord {
	header?: unknown;
	title?: unknown;
	titleUrl?: unknown;
	time?: unknown;
	products?: unknown;
}

function mapActivity(entries: Entries): MappingResult {
	const watch: DraftItem[] = [];
	const search: DraftItem[] = [];
	let jsonFiles = 0;
	let skipped = 0;
	for (const [name, bytes] of Object.entries(entries)) {
		if (ext(name) !== 'json') continue;
		let parsed: unknown;
		try {
			parsed = JSON.parse(decode(bytes));
		} catch {
			continue;
		}
		if (!Array.isArray(parsed)) continue;
		jsonFiles++;
		for (const raw of parsed) {
			if (!raw || typeof raw !== 'object') continue;
			const r = raw as ActivityRecord;
			const title = typeof r.title === 'string' ? r.title : '';
			const time = iso(typeof r.time === 'string' ? r.time : undefined);
			const fromYouTube =
				(typeof r.header === 'string' ? r.header : '').toLowerCase().includes('youtube') ||
				(Array.isArray(r.products) &&
					r.products.some((p) => String(p).toLowerCase().includes('youtube')));
			if (!fromYouTube) continue;
			const url = safeUrl(typeof r.titleUrl === 'string' ? r.titleUrl : undefined);
			const watched = /^Watched\s+/.exec(title);
			const searched = /^Searched for\s+/.exec(title);
			const kind = watched ? 'watch' : searched ? 'search' : null;
			const text = clamp(title.slice((watched ?? searched)?.[0].length ?? 0), LIMITS.title);
			if (!kind || !text) {
				skipped++;
				continue;
			}
			// Activity has no id of its own: what and when identify it.
			(kind === 'watch' ? watch : search).push({
				kind,
				sourceKey: `yt:${kind}:${time ?? ''}:${text}`,
				title: text,
				url,
				time
			});
		}
	}
	if (!jsonFiles) return empty('No activity file found in this archive.');

	const notes: string[] = [];
	const newestFirst = (a: DraftItem, b: DraftItem) => (b.time ?? '').localeCompare(a.time ?? '');
	const keep = (list: DraftItem[], what: string) => {
		list.sort(newestFirst);
		if (list.length > LIMITS.activityPerKind)
			notes.push(`Kept the ${LIMITS.activityPerKind} most recent ${what} of ${list.length}.`);
		return list.slice(0, LIMITS.activityPerKind);
	};
	return {
		items: [...keep(watch, 'watched videos'), ...keep(search, 'searches')],
		profile: null,
		skipped,
		notes
	};
}

// ---------- details ("meta") ----------

/** Adds a labelled value. The same label twice (a repeated column, several rows) becomes a list. */
function addMeta(meta: Meta, label: string, raw: string) {
	const value = clamp(raw, LIMITS.metaValue);
	if (!value || !label) return;
	const have = meta[label];
	if (have === undefined) {
		if (Object.keys(meta).length < LIMITS.metaKeys) meta[label] = value;
		return;
	}
	const list = Array.isArray(have) ? have : [have];
	if (!list.includes(value) && list.length < LIMITS.metaList) list.push(value);
	meta[label] = list.length === 1 ? list[0] : list;
}

/** 83000 → "1:23", 3725000 → "1:02:05". */
function duration(ms: string): string | undefined {
	const n = Number(ms);
	if (!Number.isFinite(n) || n < 0) return undefined;
	const total = Math.round(n / 1000);
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const sec = String(total % 60).padStart(2, '0');
	return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

// ---------- youtube.public_videos → videos, with everything Google exports about them ----------

/**
 * The export holds several CSVs about each video, all keyed by its id: the video itself, where it
 * was recorded, its title and description as text segments, its interactive stickers and brand
 * collaborations. They are merged into one Chirp video whose details keep every column.
 * The video FILES in the archive are never read (see zip.ts); Chirp stores the details and a
 * link to the video on YouTube.
 */
const VIDEO_SECTIONS: { name: string; test: (h: string[]) => boolean; idColumn: string }[] = [
	{
		name: 'Recording',
		test: (h) => h.some((c) => c.startsWith('video recording')),
		idColumn: 'video id'
	},
	{
		name: 'Text',
		test: (h) => h.includes('title text segments') || h.includes('description text segments'),
		idColumn: 'video id'
	},
	{
		name: 'Sticker',
		test: (h) => h.includes('video interactions id'),
		idColumn: 'video interactions id'
	},
	{
		name: 'Collaboration',
		test: (h) => h.includes('brand collaboration channel id'),
		idColumn: 'video id'
	}
];

function mapVideos(entries: Entries): MappingResult {
	const mains = tablesWith(
		entries,
		(h) =>
			h.includes('video id') &&
			h.includes('video title original') &&
			!VIDEO_SECTIONS.some((s) => s.test(h))
	);
	if (!mains.length) return empty('No videos file found in this archive.');

	// One video per id: Google can write several rows for one (a row per tag, for instance).
	const videos = new Map<string, { meta: Meta; table: Table; row: Row }>();
	let skipped = 0;
	let notPublic = 0;
	for (const t of mains)
		for (const r of t.rows) {
			const id = get(r, 'video id');
			if (!id || !ID.test(id)) {
				skipped++;
				continue;
			}
			const privacy = get(r, 'privacy');
			if (privacy && privacy.toLowerCase() !== 'public') {
				notPublic++;
				continue;
			}
			const v = videos.get(id) ?? { meta: {}, table: t, row: r };
			videos.set(id, v);
			for (const h of t.header) {
				if (!h || h === 'video title original' || h === 'video description original') continue;
				for (const value of r[h] ?? []) addMeta(v.meta, t.labels[h] ?? h, value);
			}
			const length = duration(get(r, 'approx duration ms'));
			if (length && !v.meta.Duration) v.meta.Duration = length;
		}

	// Details from the other CSVs, labelled by what they are about: "Recording · Video Recording Country".
	for (const section of VIDEO_SECTIONS)
		for (const t of tablesWith(entries, section.test))
			for (const r of t.rows) {
				const v = videos.get(get(r, section.idColumn));
				if (!v) continue;
				for (const h of t.header) {
					if (!h || h === section.idColumn || h === 'video id') continue;
					const label = `${section.name} · ${t.labels[h] ?? h}`;
					const values = h.endsWith('text segments')
						? [(r[h] ?? []).map(textFromCell).join('')]
						: (r[h] ?? []);
					for (const value of values) addMeta(v.meta, label, value);
				}
			}

	const items: DraftItem[] = [];
	for (const [id, v] of videos) {
		const title = clamp(get(v.row, 'video title original'), LIMITS.title);
		const time = iso(get(v.row, 'video publish timestamp') || get(v.row, 'video create timestamp'));
		items.push({
			kind: 'video',
			sourceKey: `yt:video:${id}`,
			title: title || 'Untitled video',
			body: clamp(get(v.row, 'video description original'), LIMITS.text),
			url: youtube('watch?v=', id),
			time,
			meta: v.meta
		});
	}
	const notes: string[] = [];
	if (notPublic)
		notes.push(
			`${notPublic} private or unlisted video${notPublic === 1 ? ' was' : 's were'} left out.`
		);
	if (items.length)
		notes.push('The video files stay on YouTube: Chirp keeps their details and a link.');
	return finish(items, skipped, notes);
}

// ---------- play.* → library ----------

type PlaySource = 'library' | 'install' | 'purchase' | 'subscription';
const PLAY_LABEL: Record<PlaySource, string> = {
	library: 'In your library',
	install: 'Installed app',
	purchase: 'Purchase',
	subscription: 'Subscription'
};

/** Google writes Play records as JSON, with the item in a `doc` object (sometimes as a JSON string). */
function asObject(v: unknown): Record<string, unknown> | null {
	if (typeof v === 'string' && v.trim().startsWith('{')) {
		try {
			return asObject(JSON.parse(v));
		} catch {
			return null;
		}
	}
	return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

interface PlayRecord {
	doc: Record<string, unknown>;
	fields: Record<string, unknown>;
}

/**
 * Every object with a `doc` that has a title, however deep it is wrapped (Google documents the
 * fields, not the wrapper keys around them). Stops at a record: it never searches inside one.
 */
function playRecords(json: unknown, depth = 0, out: PlayRecord[] = []): PlayRecord[] {
	if (depth > 4 || out.length > 50_000) return out;
	if (Array.isArray(json)) {
		for (const x of json) playRecords(x, depth + 1, out);
		return out;
	}
	const o = asObject(json);
	if (!o) return out;
	const doc = asObject(o.doc);
	if (doc && typeof doc.title === 'string' && doc.title.trim()) out.push({ doc, fields: o });
	else for (const v of Object.values(o)) playRecords(v, depth + 1, out);
	return out;
}

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

/** An app's package name from wherever the doc keeps it, or ''. */
function packageName(doc: Record<string, unknown>): string {
	const docid = asObject(doc.docid);
	for (const c of [docid?.backendDocId, doc.backendDocId, doc.docId, doc.packageName, doc.id]) {
		const s = text(c);
		if (PACKAGE.test(s)) return s;
	}
	return '';
}

function storeUrl(title: string, type: string, pkg: string): string {
	if (pkg) return `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}`;
	const t = type.toLowerCase();
	const c = /book/.test(t)
		? 'books'
		: /movie|tv|show/.test(t)
			? 'movies'
			: /music|album|track|song/.test(t)
				? 'music'
				: 'apps';
	return `https://play.google.com/store/search?q=${encodeURIComponent(title.slice(0, 100))}&c=${c}`;
}

/** A price block like {"price":{"micros":..}} is not worth parsing: show it only if it is short text. */
function short(v: unknown): string {
	if (typeof v === 'string') return v;
	const o = asObject(v);
	if (!o) return '';
	const j = JSON.stringify(o);
	return j.length <= 200 ? j : '';
}

function playMapper(source: PlaySource, none: string) {
	return (entries: Entries): MappingResult => {
		const items: DraftItem[] = [];
		let files = 0;
		let skipped = 0;
		for (const [name, bytes] of Object.entries(entries)) {
			if (ext(name) !== 'json') continue;
			let parsed: unknown;
			try {
				parsed = JSON.parse(decode(bytes));
			} catch {
				continue;
			}
			const found = playRecords(parsed);
			if (!found.length) continue;
			files++;
			for (const { doc, fields } of found) {
				const title = clamp(text(doc.title), LIMITS.title);
				const type = clamp(text(doc.documentType) || text(doc.type), 60);
				if (!title) {
					skipped++;
					continue;
				}
				const meta: Meta = {};
				addMeta(meta, 'Source', PLAY_LABEL[source]);
				addMeta(meta, 'Type', type);
				addMeta(meta, 'By', text(doc.creator));
				let time: string | undefined;
				// Only what is about the ITEM. Device models, payment methods, who paid in a family,
				// gift messages and cancellation history are not copied (see catalog.ts "leavesOut").
				if (source === 'library') {
					time = iso(text(fields.acquisitionTime));
					addMeta(meta, 'Added to library', time ?? '');
				} else if (source === 'install') {
					time = iso(text(fields.firstInstallationTime));
					addMeta(meta, 'First installed', time ?? '');
					addMeta(meta, 'Last updated', iso(text(fields.lastUpdateTime)) ?? '');
				} else if (source === 'purchase') {
					time = iso(text(fields.purchaseTime));
					addMeta(meta, 'Purchased', time ?? '');
					addMeta(meta, 'Price', text(fields.invoicePrice));
					addMeta(meta, 'Status', text(fields.purchaseState));
					addMeta(meta, 'Country', text(fields.userCountry));
					addMeta(meta, 'Language', text(fields.userLanguageCode));
				} else {
					const renews = iso(text(fields.renewalDate));
					const expires = iso(text(fields.expirationDate));
					time = renews ?? expires;
					addMeta(meta, 'Status', text(fields.state));
					addMeta(meta, 'Renews', renews ?? '');
					addMeta(meta, 'Expires', expires ?? '');
					addMeta(meta, 'Price', short(fields.pricing));
				}
				const parts = [type, typeof meta.Price === 'string' ? meta.Price : ''].filter(Boolean);
				items.push({
					kind: 'library',
					sourceKey: `play:${source}:${type}:${title}:${time ?? ''}`,
					title,
					body: parts.join(' · '),
					url: storeUrl(title, type, packageName(doc)),
					time,
					meta
				});
			}
		}
		return files ? finish(items, skipped, []) : empty(none);
	};
}

// ---------- entry point ----------

const MAPPERS: Record<string, (entries: Entries) => MappingResult> = {
	'youtube.public_videos': mapVideos,
	'play.library': playMapper('library', 'No Play library file found in this archive.'),
	'play.installs': playMapper('install', 'No Play installs file found in this archive.'),
	'play.purchases': playMapper('purchase', 'No Play purchases file found in this archive.'),
	'play.subscriptions': playMapper(
		'subscription',
		'No Play subscriptions file found in this archive.'
	),
	'youtube.channel': mapChannel,
	'youtube.posts': mapPosts,
	'youtube.comments': mapComments,
	'youtube.subscriptions': mapSubscriptions,
	'myactivity.youtube': mapActivity
};

export const isImportable = (group: string) => Object.hasOwn(MAPPERS, group);

export function mapGoogleGroup(group: string, entries: Entries): MappingResult {
	return isImportable(group) ? MAPPERS[group](entries) : empty(`Chirp cannot import ${group} yet.`);
}
