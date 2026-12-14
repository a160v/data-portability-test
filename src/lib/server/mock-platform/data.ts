import { zipSync, strToU8 } from 'fflate';
import { MOCK_PLATFORM_NAME } from './config';
import { getProfile, itemsInRange, readImage, type ChirpItem } from '../chirp/store';

const json = (v: unknown) => strToU8(JSON.stringify(v, null, 2));
const header = MOCK_PLATFORM_NAME;

/** `posts` is split in two parts to show that `urls` is a list. */
export const partsFor = (group: string) => (group === 'posts' ? 2 : 1);

/** A CSV cell: quoted when it holds a comma, quote or line break. */
const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

const EXT: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/gif': 'gif',
	'image/webp': 'webp'
};

/** Google "Activity record" shape (header, title, titleUrl, time, products): importers can reuse parsers. */
function activityRecords(items: ChirpItem[], verb: string, product: string) {
	return items.map((i) => ({
		header,
		title: `${verb} ${i.title}`,
		...(i.url ? { titleUrl: i.url } : {}),
		time: i.time,
		products: [product]
	}));
}

/**
 * Build one ZIP part of an archive. Content comes from the user's own Chirp (store.ts): what they
 * see on Chirp is exactly what lands in their portability archive. `sessionId` null (a grant
 * made before grants were tied to a user) means an empty Chirp.
 */
export function buildArchive(
	group: string,
	part: number,
	range: { start?: string | null; end?: string | null },
	sessionId: string | null
): Uint8Array {
	const files: Record<string, Uint8Array> = {};
	const root = `Chirp/${group}`;
	const items = (kind: Parameters<typeof itemsInRange>[1], r = {}) =>
		sessionId ? itemsInRange(sessionId, kind, r) : [];

	if (group === 'activity.watch') {
		files[`${root}/MyActivity.json`] = json(
			activityRecords(items('watch', range), 'Watched', 'Chirp Video')
		);
	} else if (group === 'activity.search') {
		files[`${root}/MyActivity.json`] = json(
			activityRecords(items('search', range), 'Searched for', 'Chirp Search')
		);
	} else if (group === 'profile') {
		const p = sessionId ? getProfile(sessionId) : null;
		files[`${root}/profile.json`] = json(
			p?.imported
				? {
						name: p.name,
						handle: p.handle,
						bio: p.bio,
						country: p.country,
						joined: new Date(p.joinedAt).toISOString()
					}
				: {}
		);
	} else if (group === 'connections') {
		// Chirp only knows who the user follows: nobody can follow a Chirp that was imported.
		files[`${root}/followers.json`] = json([]);
		files[`${root}/following.csv`] = strToU8(
			'name,url,source_id\n' +
				items('following')
					.map((f) => [f.title, f.url ?? '', f.body].map(cell).join(','))
					.join('\n')
		);
	} else if (group === 'posts') {
		const all = items('post');
		const perPart = Math.ceil(all.length / 2);
		const mine = part === 0 ? all.slice(0, perPart) : all.slice(perPart);
		const images = new Map<string, { bytes: Uint8Array; name: string }>();
		for (const p of mine) {
			const img = p.hasImage && sessionId ? readImage(sessionId, p.id) : null;
			if (img)
				images.set(p.id, {
					bytes: new Uint8Array(img.bytes),
					name: `media/post-${p.id}.${EXT[img.mime] ?? 'bin'}`
				});
		}
		files[`${root}/posts-${part + 1}.json`] = json(
			mine.map((p) => ({
				header,
				title: p.body || p.title,
				...(p.url ? { titleUrl: p.url } : {}),
				time: p.time,
				products: ['Chirp Posts'],
				// Same convention as Google's Activity records: attachments are local file names.
				...(images.has(p.id) ? { imageFile: images.get(p.id)!.name } : {})
			}))
		);
		for (const img of images.values()) files[`${root}/${img.name}`] = img.bytes;
	} else if (group === 'videos' || group === 'library') {
		// Chirp keeps the details of a video (and a link), never the video file.
		files[`${root}/${group}.json`] = json(
			items(group === 'videos' ? 'video' : 'library').map((v) => ({
				title: v.title,
				description: v.body,
				...(v.url ? { url: v.url } : {}),
				time: v.time,
				details: v.meta ?? {}
			}))
		);
	} else if (group === 'comments') {
		files[`${root}/comments.json`] = json(
			items('comment').map((c) => ({
				header,
				title: `Wrote ${c.title}: "${c.body}"`,
				...(c.url ? { titleUrl: c.url } : {}),
				time: c.time,
				products: ['Chirp Comments'],
				text: c.body
			}))
		);
	} else {
		// diagnostics.flaky and anything else: a small sample so the export isn't empty.
		files[`${root}/${group.replace('.', '_')}.json`] = json(
			items('post')
				.slice(0, 10)
				.map((p) => ({ header, title: p.body || p.title, time: p.time, products: ['Chirp Posts'] }))
		);
	}

	files[`${root}/README.txt`] = strToU8(
		`${MOCK_PLATFORM_NAME} data export\nResource group: ${group}\nGenerated: ${new Date().toISOString()}\nSchema: https://chirp.example/portability/schema/${group}\n`
	);
	return zipSync(files, { level: 6 });
}
