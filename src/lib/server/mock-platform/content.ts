/**
 * The fake user's content on Chirp: posts with pictures, comments, conversations, people, activity.
 * One source of truth: the Chirp profile pages AND the export archives are built from this, so
 * what the user sees on the platform is exactly what lands in their portability archive.
 */

/** Deterministic PRNG so every workshop run (and every page load) shows the same "user". */
export function rng(seed: string) {
	let h = 2166136261;
	for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
	return () => {
		h = Math.imul(h ^ (h >>> 15), 2246822507);
		h = Math.imul(h ^ (h >>> 13), 3266489909);
		return ((h ^= h >>> 16) >>> 0) / 4294967296;
	};
}

const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const DAY = 864e5;
/** Midnight UTC today: content is stable within a day and always looks recent. */
const ANCHOR = Math.floor(Date.now() / DAY) * DAY;
const ago = (ms: number) => new Date(ANCHOR - ms).toISOString();

export interface Person {
	handle: string;
	name: string;
}

export const PROFILE = {
	name: 'Demo User',
	handle: '@demo',
	bio: 'Cycling, sourdough and EU digital policy. Here for the workshop.',
	joined: '2019-04-02T10:00:00Z',
	language: 'en',
	country: 'BE'
};

export const PEOPLE: Person[] = [
	{ handle: '@ana', name: 'Ana Ferreira' },
	{ handle: '@bram', name: 'Bram de Vries' },
	{ handle: '@chen', name: 'Chen Wei' },
	{ handle: '@dalia', name: 'Dalia Haddad' },
	{ handle: '@emil', name: 'Emil Novak' },
	{ handle: '@farah', name: 'Farah Karimi' },
	{ handle: '@gus', name: 'Gus Lindqvist' },
	{ handle: '@hana', name: 'Hana Sato' }
];

// ---------------- posts + pictures ----------------

export type Scene = 'mountains' | 'sea' | 'city';

export interface Post {
	id: number;
	text: string;
	time: string;
	likes: number;
	/** Which generated picture is attached; null for text-only posts. */
	scene: Scene | null;
}

const N_POSTS = 30;
const SCENES: Scene[] = ['mountains', 'sea', 'city'];
const OPENERS: Record<Scene, string[]> = {
	mountains: ['Weekend hike in the', 'Fresh snow in the', 'Sunset over the', 'Early start in the'],
	sea: [
		'Evening walk in',
		'Coffee by the water in',
		'Windy day in',
		'Sunrise ride along the coast near'
	],
	city: ['Rooftops of', 'Late night in', 'Market morning in', 'Lost in']
};
const PLACES: Record<Scene, string[]> = {
	mountains: ['Alps', 'Pyrenees', 'Dolomites', 'Ardennes'],
	sea: ['Ostend', 'Lisbon', 'Biarritz', 'Zeebrugge'],
	city: ['Brussels', 'Ghent', 'Porto', 'Berlin']
};
const TEXT_ONLY = [
	'Reading the DMA portability article for the fifth time. Still finding new details.',
	'Hot take: your data should be as easy to leave with as it was to hand over.',
	'My sourdough starter has a name now. It is called Margaret.',
	'Anyone going to the data portability workshop on Thursday?',
	'Switching apps should not mean losing ten years of memories.',
	'Rainy day, good jazz, nothing else to report.'
];

let postsCache: Post[] | undefined;
export function getPosts(): Post[] {
	if (postsCache) return postsCache;
	const r = rng('posts');
	const out: Post[] = [];
	let images = 0;
	for (let i = 0; i < N_POSTS; i++) {
		const time = ago(i * 11 * DAY + Math.floor(r() * DAY));
		const likes = Math.floor(r() * 180);
		if (i % 5 === 4) {
			out.push({
				id: i + 1,
				text: TEXT_ONLY[Math.floor(i / 5) % TEXT_ONLY.length],
				time,
				likes,
				scene: null
			});
			continue;
		}
		const scene = SCENES[images % 3];
		const k = Math.floor(images / 3);
		images++;
		const text = `${OPENERS[scene][k % 4]} ${PLACES[scene][(k + Math.floor(k / 4)) % 4]}.`;
		out.push({ id: i + 1, text, time, likes, scene });
	}
	return (postsCache = out);
}
export const POST_COUNT = N_POSTS;

const PALETTES: Record<Scene, [string, string, string, string][]> = {
	mountains: [
		['#fde68a', '#fb923c', '#475569', '#1e293b'],
		['#bfdbfe', '#818cf8', '#334155', '#0f172a']
	],
	sea: [
		['#fecaca', '#f97316', '#0e7490', '#164e63'],
		['#c7d2fe', '#38bdf8', '#0369a1', '#0c4a6e']
	],
	city: [
		['#fbcfe8', '#a78bfa', '#312e81', '#1e1b4b'],
		['#fed7aa', '#f472b6', '#3b0764', '#1e1b4b']
	]
};

/** A generated picture for a post (no binary assets needed). Also what ends up in the export. */
export function postImageSvg(post: Post): string {
	const scene = post.scene ?? 'mountains';
	const r = rng(`img-${post.id}`);
	const [top, bottom, far, near] = pick(r, PALETTES[scene]);
	const W = 800;
	const H = 600;
	const sunX = Math.round(140 + r() * 520);
	const sunY = Math.round(110 + r() * 110);
	const sunR = Math.round(36 + r() * 28);

	const ridge = (base: number, amp: number, steps: number, fill: string, opacity = 1) => {
		const pts = [`0,${H}`];
		for (let s = 0; s <= steps; s++)
			pts.push(`${Math.round((s * W) / steps)},${Math.round(base - r() * amp)}`);
		pts.push(`${W},${H}`);
		return `<polygon points="${pts.join(' ')}" fill="${fill}" opacity="${opacity}"/>`;
	};

	let ground = '';
	if (scene === 'mountains') {
		ground = ridge(400, 170, 8, far, 0.9) + ridge(480, 110, 10, near);
	} else if (scene === 'sea') {
		ground =
			`<rect y="360" width="${W}" height="${H - 360}" fill="${far}"/>` +
			`<rect x="${sunX - sunR / 2}" y="360" width="${sunR}" height="200" fill="#fff" opacity=".25"/>` +
			ridge(520, 30, 16, near, 0.8);
	} else {
		let x = 0;
		let i = 0;
		while (x < W) {
			const w = 40 + Math.floor(r() * 60);
			const h = 120 + Math.floor(r() * 260);
			ground += `<rect x="${x}" y="${H - h}" width="${w}" height="${h}" fill="${i++ % 2 ? far : near}"/>`;
			for (let wy = H - h + 16; wy < H - 16; wy += 28)
				for (let wx = x + 10; wx < x + w - 12; wx += 18)
					if (r() > 0.55)
						ground += `<rect x="${wx}" y="${wy}" width="8" height="10" fill="#fde68a" opacity=".8"/>`;
			x += w + 2;
		}
	}

	return (
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">` +
		`<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>` +
		`<rect width="${W}" height="${H}" fill="url(#g)"/>` +
		`<circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="#fff" opacity=".85"/>` +
		ground +
		`</svg>`
	);
}

// ---------------- comments ----------------

export interface Comment {
	id: number;
	onHandle: string;
	onName: string;
	onSnippet: string;
	text: string;
	time: string;
}

const COMMENT_TEXTS = [
	'Love this!',
	'Great shot, where was it taken?',
	'Totally agree. Portability should be the default.',
	'Count me in for the next ride.',
	'Ha, same here 😄',
	'Sharing this with my team.',
	'Can you post the recipe?',
	'This made my morning.',
	'Good point, never thought of it that way.',
	'See you at the workshop!'
];
const THEIR_POSTS = [
	'their sourdough starter',
	'a thread on the Digital Markets Act',
	'the Sunday group ride',
	'photos from Lisbon',
	'a new jazz playlist',
	'the federation debate',
	'a hiking route in the Ardennes'
];

let commentsCache: Comment[] | undefined;
export function getComments(): Comment[] {
	if (commentsCache) return commentsCache;
	const r = rng('comments');
	return (commentsCache = Array.from({ length: 16 }, (_, k) => {
		const who = pick(r, PEOPLE);
		return {
			id: k + 1,
			onHandle: who.handle,
			onName: who.name,
			onSnippet: pick(r, THEIR_POSTS),
			text: pick(r, COMMENT_TEXTS),
			time: ago(k * 18 * DAY + Math.floor(r() * 5 * DAY))
		};
	}));
}

// ---------------- messages ----------------

export interface Message {
	from: 'me' | 'them';
	text: string;
	time: string;
}
export interface Conversation {
	with: Person;
	messages: Message[];
}

const FROM_THEM = [
	'Are you joining the portability workshop on Thursday?',
	'Just exported my data, it was surprisingly easy!',
	'Can you send me the slides when you have them?',
	'Did you see the new guidance on the DMA?',
	'Lunch tomorrow?',
	'That ride last weekend was amazing.',
	'Thanks for the recommendation!',
	'Not sure I want to share my messages with another app...'
];
const FROM_ME = [
	'Yes, see you there!',
	'Nice, which app did you use?',
	'Sure, sending them tonight.',
	'Yes! Finally something for users.',
	'Sounds good, 12:30?',
	'We should do it again soon.',
	'Anytime 🙂',
	'Fair. You can untick it when you give consent.'
];

let convoCache: Conversation[] | undefined;
export function getConversations(): Conversation[] {
	if (convoCache) return convoCache;
	const r = rng('messages');
	const convos = PEOPLE.slice(0, 5).map((person, c) => {
		const n = 4 + Math.floor(r() * 4);
		let t = ANCHOR - (3 + c * 9) * DAY + Math.floor(r() * DAY);
		const messages: Message[] = [];
		for (let m = 0; m < n; m++) {
			const from = m % 2 === 0 ? 'them' : 'me';
			t += (5 + Math.floor(r() * 115)) * 60_000;
			messages.push({
				from,
				text: pick(r, from === 'them' ? FROM_THEM : FROM_ME),
				time: new Date(t).toISOString()
			});
		}
		return { with: person, messages };
	});
	return (convoCache = convos.sort((a, b) =>
		b.messages.at(-1)!.time.localeCompare(a.messages.at(-1)!.time)
	));
}

// ---------------- people ----------------

export interface Connection extends Person {
	since: string;
}
export const getFollowers = (): Connection[] => {
	const r = rng('followers');
	return PEOPLE.map((p) => ({ ...p, since: ago(Math.floor(r() * 900) * DAY) }));
};
export const getFollowing = (): Connection[] => {
	const r = rng('following');
	return PEOPLE.slice(0, 5).map((p) => ({ ...p, since: ago(Math.floor(r() * 900) * DAY) }));
};

// ---------------- activity ----------------

const VIDEOS = [
	'Intro to data portability',
	'DMA explained in 5 minutes',
	'Live coding: OAuth from scratch',
	'Sourdough for beginners',
	'Tour de France highlights'
];
const SEARCHES = [
	'how to export my data',
	'GDPR article 20',
	'best hiking trails',
	'svelte remote functions',
	'data act cloud switching',
	'vegan ramen'
];
const ADVERTISERS = ['BikeCo', 'Flourish Bakery', 'CloudMove', 'TrailGear'];

export interface ActivityRecord {
	header: string;
	title: string;
	titleUrl?: string;
	time: string;
	products: string[];
	details?: { name: string }[];
}

/** Google "Activity record" shape (header, title, titleUrl, time, products): importers can reuse parsers. */
export function activity(group: string, count: number, from: number, to: number): ActivityRecord[] {
	const r = rng(group);
	const out: ActivityRecord[] = [];
	for (let i = 0; i < count; i++) {
		const time = new Date(to - r() * (to - from)).toISOString();
		const header = 'Chirp';
		if (group === 'activity.watch') {
			const v = pick(r, VIDEOS);
			out.push({
				header,
				time,
				title: `Watched ${v}`,
				titleUrl: `https://chirp.example/v/${encodeURIComponent(v)}`,
				products: ['Chirp Video']
			});
		} else if (group === 'activity.search') {
			const q = pick(r, SEARCHES);
			out.push({
				header,
				time,
				title: `Searched for ${q}`,
				titleUrl: `https://chirp.example/search?q=${encodeURIComponent(q)}`,
				products: ['Chirp Search']
			});
		} else {
			out.push({
				header,
				time,
				title: `Clicked an ad from ${pick(r, ADVERTISERS)}`,
				products: ['Chirp Ads'],
				details: [{ name: 'From Chirp Ads' }]
			});
		}
	}
	return out.sort((a, b) => b.time.localeCompare(a.time));
}

export function getActivity() {
	const from = ANCHOR - 60 * DAY;
	return {
		watch: activity('activity.watch', 8, from, ANCHOR),
		search: activity('activity.search', 8, from, ANCHOR),
		ads: activity('activity.ads', 6, from, ANCHOR)
	};
}
