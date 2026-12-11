import { zipSync, strToU8 } from 'fflate';
import { MOCK_PLATFORM_NAME } from './config';
import {
	PROFILE,
	activity,
	getComments,
	getConversations,
	getFollowers,
	getFollowing,
	getPosts,
	postImageSvg
} from './content';

const json = (v: unknown) => strToU8(JSON.stringify(v, null, 2));
const header = MOCK_PLATFORM_NAME;

/** `posts` is split in two parts to show that `urls` is a list. */
export const partsFor = (group: string) => (group === 'posts' ? 2 : 1);

/** Build one ZIP part of an archive. Content comes from content.ts: same data the user sees on Chirp. */
export function buildArchive(
	group: string,
	part: number,
	range: { start?: string | null; end?: string | null }
): Uint8Array {
	const files: Record<string, Uint8Array> = {};
	const root = `Chirp/${group}`;

	if (group.startsWith('activity.')) {
		const to = range.end ? Date.parse(range.end) : Date.now();
		const from = range.start ? Date.parse(range.start) : to - 365 * 864e5;
		const n = Math.max(5, Math.round(((to - from) / 864e5) * 0.8));
		files[`${root}/MyActivity.json`] = json(activity(group, Math.min(n, 800), from, to));
	} else if (group === 'profile') {
		files[`${root}/profile.json`] = json({ ...PROFILE, joined: PROFILE.joined });
	} else if (group === 'connections') {
		files[`${root}/followers.json`] = json(
			getFollowers().map((p) => ({
				header: 'Followers',
				title: `${p.handle} follows you`,
				handle: p.handle,
				name: p.name,
				time: p.since
			}))
		);
		files[`${root}/following.csv`] = strToU8(
			'handle,name,since\n' +
				getFollowing()
					.map((p) => `${p.handle},${p.name},${p.since.slice(0, 10)}`)
					.join('\n')
		);
	} else if (group === 'posts') {
		const all = getPosts();
		const perPart = Math.ceil(all.length / 2);
		const mine = part === 0 ? all.slice(0, perPart) : all.slice(perPart);
		files[`${root}/posts-${part + 1}.json`] = json(
			mine.map((p) => ({
				header,
				title: p.text,
				titleUrl: `https://chirp.example/p/${p.id}`,
				time: p.time,
				products: ['Chirp Posts'],
				likes: p.likes,
				// Same convention as Google's Activity records: attachments are local file names.
				...(p.scene ? { imageFile: `media/post-${p.id}.svg` } : {})
			}))
		);
		for (const p of mine)
			if (p.scene) files[`${root}/media/post-${p.id}.svg`] = strToU8(postImageSvg(p));
	} else if (group === 'comments') {
		files[`${root}/comments.json`] = json(
			getComments().map((c) => ({
				header,
				title: `Commented on ${c.onHandle}'s post about ${c.onSnippet}: "${c.text}"`,
				time: c.time,
				products: ['Chirp Comments'],
				text: c.text,
				onPostBy: c.onHandle
			}))
		);
	} else if (group === 'messages') {
		const records = getConversations().flatMap((c) =>
			c.messages.map((m) => ({
				header,
				title: `${m.from === 'me' ? `You to ${c.with.handle}` : `${c.with.handle} to you`}: ${m.text}`,
				time: m.time,
				products: ['Chirp Messages'],
				conversationWith: c.with.handle,
				direction: m.from === 'me' ? 'sent' : 'received',
				text: m.text
			}))
		);
		files[`${root}/messages.json`] = json(records.sort((a, b) => b.time.localeCompare(a.time)));
	} else {
		// diagnostics.flaky and anything else: a small sample so the export isn't empty.
		files[`${root}/${group.replace('.', '_')}.json`] = json(
			getPosts()
				.slice(0, 10)
				.map((p) => ({ header, title: p.text, time: p.time, products: ['Chirp Posts'] }))
		);
	}

	files[`${root}/README.txt`] = strToU8(
		`${MOCK_PLATFORM_NAME} data export\nResource group: ${group}\nGenerated: ${new Date().toISOString()}\nSchema: https://chirp.example/portability/schema/${group}\n`
	);
	return zipSync(files, { level: 6 });
}
