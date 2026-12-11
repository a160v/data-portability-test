/**
 * Read fields out of payloads Meta sent. They are untrusted and loosely typed (the DTP README
 * and schemas disagree), so every access is defensive, and nothing here produces a link.
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** `published` arrives as an ISO date, epoch seconds (number) or epoch seconds as a string. */
export function parseTime(v: unknown): number | null {
	if (typeof v === 'number' || (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v))) {
		const n = Number(v);
		return n > 1e11 ? n : n * 1000;
	}
	if (typeof v === 'string') {
		const t = Date.parse(v);
		return Number.isFinite(t) ? t : null;
	}
	return null;
}

export interface PostView {
	title: string;
	content: string;
	published: number | null;
	kind: string;
	actor: string;
	attachments: number;
	place: string;
}

export function postView(meta: unknown): PostView {
	const payload = isObj(meta) && isObj(meta.payload) ? meta.payload : {};
	const activity = isObj(payload.activity) ? payload.activity : {};
	const actor =
		isObj(payload.metadata) && isObj(payload.metadata.actor) ? payload.metadata.actor : {};
	return {
		title: str(activity.title),
		content: str(activity.content),
		published: parseTime(activity.published),
		kind: str(activity.type),
		actor: str(actor.name) || str(actor.id),
		attachments: Array.isArray(activity.attachments) ? activity.attachments.length : 0,
		place: isObj(activity.location) ? str(activity.location.name) : ''
	};
}

export function eventView(meta: unknown) {
	const p = isObj(meta) && isObj(meta.payload) ? meta.payload : {};
	const time = (v: unknown) => (isObj(v) ? parseTime(v.dateTime) : null);
	return {
		kind: str(p['@type']),
		notes: str(p.notes) || str(p.description),
		location: str(p.location),
		start: time(p.startTime),
		end: time(p.endTime)
	};
}

export const fmtBytes = (n: number) =>
	n < 1024
		? `${n} B`
		: n < 1024 ** 2
			? `${(n / 1024).toFixed(1)} KB`
			: `${(n / 1024 ** 2).toFixed(1)} MB`;
