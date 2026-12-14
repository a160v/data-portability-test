import assert from 'node:assert/strict';
import {
	mapGoogleGroup,
	parseCsv,
	textFromCell,
	sniffImage,
	toHandle,
	safeUrl
} from '../src/lib/server/chirp/google-mapping.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3]);
const svg = enc('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
let n = 0;
const t = (name: string, fn: () => void) => {
	fn();
	n++;
	console.log('ok -', name);
};

t('csv: quotes, commas, embedded newlines, CRLF, BOM-free', () => {
	const rows = parseCsv('a,b,c\r\n"x, y","he said ""hi""","line1\nline2"\r\n1,2,3\r\n');
	assert.deepEqual(rows, [
		['a', 'b', 'c'],
		['x, y', 'he said "hi"', 'line1\nline2'],
		['1', '2', '3']
	]);
});
t('textFromCell: json object, segments, plain, bracket-prefixed plain', () => {
	assert.equal(textFromCell('{"text":"Welcome!"}'), 'Welcome!');
	assert.equal(textFromCell('[{"text":"This "},{"text":"is great"}]'), 'This is great');
	assert.equal(textFromCell('plain text'), 'plain text');
	assert.equal(textFromCell('[not json] but text'), '[not json] but text');
});
t('sniffImage: png yes, svg no, html no, tiny no', () => {
	assert.equal(sniffImage(png), 'image/png');
	assert.equal(sniffImage(svg), null);
	assert.equal(sniffImage(enc('<html>hello world</html>')), null);
	assert.equal(sniffImage(new Uint8Array([0x89, 0x50])), null);
});
t('safeUrl: only http(s)', () => {
	assert.equal(safeUrl('javascript:alert(1)'), undefined);
	assert.equal(safeUrl('data:text/html,x'), undefined);
	assert.equal(
		safeUrl('https://www.youtube.com/watch?v=abc'),
		'https://www.youtube.com/watch?v=abc'
	);
});
t('toHandle', () => {
	assert.equal(toHandle("Zoë's Bakery!"), '@zoesbakery');
	assert.equal(toHandle('!!!'), '@you');
});

t('subscriptions', () => {
	const csv =
		'Channel ID,Channel URL,Channel Title\nUCkRfArvrzheW2E7b6SVT7vQ,https://www.youtube.com/channel/UCkRfArvrzheW2E7b6SVT7vQ,YouTube Creators\nUCevil,javascript:alert(1),Evil Channel\n,,\n';
	const r = mapGoogleGroup('youtube.subscriptions', {
		'Takeout/anything/at/all/subscriptions.csv': enc(csv)
	});
	assert.equal(r.items.length, 2);
	assert.equal(r.items[0].kind, 'following');
	assert.equal(r.items[0].title, 'YouTube Creators');
	assert.equal(r.items[1].url, 'https://www.youtube.com/channel/UCevil'); // javascript: dropped, rebuilt from the id
	assert.equal(r.skipped, 1); // the ",," row has no id and no title
});

t('comments: json text, quoted newline, target links, reply, dedupe key', () => {
	const csv = [
		'Channel ID,Comment Create Timestamp,Comment ID,Parent Comment ID,Post ID,Video ID,Comment Text',
		'UCme,2023-07-17T17:52:49+00:00,UgzAAA,,,eKgE5Pb_W4k,"{""text"":""This is an amazing video!""}"',
		'UCme,2023-02-10T18:55:23-0900,UgzBBB,UgzAAA,,eKgE5Pb_W4k,"[{""text"":""two ""},{""text"":""parts""}]"',
		'UCme,2023-01-01T00:00:00Z,UgzCCC,,UgkPost1,,"plain\nmultiline"',
		'UCme,2023-01-01T00:00:00Z,,,,,"no id"',
		'UCme,2023-01-01T00:00:00Z,UgzDDD,,,eKgE5Pb_W4k,""'
	].join('\n');
	const r = mapGoogleGroup('youtube.comments', { 'x/comments.csv': enc(csv) });
	assert.equal(r.items.length, 3);
	assert.equal(r.skipped, 2);
	assert.equal(r.items[0].body, 'This is an amazing video!');
	assert.equal(r.items[0].url, 'https://www.youtube.com/watch?v=eKgE5Pb_W4k&lc=UgzAAA');
	assert.equal(r.items[0].time, '2023-07-17T17:52:49.000Z');
	assert.equal(r.items[1].body, 'two parts');
	assert.match(r.items[1].title ?? '', /^a reply /);
	assert.equal(r.items[1].time, new Date('2023-02-10T18:55:23-09:00').toISOString());
	assert.equal(r.items[2].body, 'plain\nmultiline');
	assert.equal(r.items[2].url, 'https://www.youtube.com/post/UgkPost1');
});

t('posts: text json, picture attached by Image Name, svg refused, shared-video fallback', () => {
	const csv = [
		'Post ID,Post Create Timestamp,Post Text,Image Name,Shared Video ID,Post Type',
		'UgwOne,2017-08-17T21:32:06Z,"{""text"":""Welcome to my YouTube channel!""}",UgwOne_image_1,,Image',
		'UgwTwo,2018-01-01T00:00:00Z,"{""text"":""with a bad picture""}",UgwTwo_image_1,,Image',
		'UgwThree,2019-01-01T00:00:00Z,,,UwsrzCVZAb9,Video',
		'UgwFour,2019-01-01T00:00:00Z,,,,Poll'
	].join('\n');
	const r = mapGoogleGroup('youtube.posts', {
		'Takeout/YouTube/posts/posts.csv': enc(csv),
		'Takeout/YouTube/posts/UgwOne_image_1.png': png,
		'Takeout/YouTube/posts/UgwTwo_image_1.png': svg // lies about being a png
	});
	assert.equal(r.items.length, 3);
	assert.equal(r.skipped, 1);
	assert.equal(r.items[0].image?.mime, 'image/png');
	assert.equal(r.items[0].body, 'Welcome to my YouTube channel!');
	assert.equal(r.items[1].image, undefined);
	assert.equal(r.items[2].body, 'Shared a video');
	assert.equal(r.items[2].url, 'https://www.youtube.com/watch?v=UwsrzCVZAb9');
});

t('channel -> profile', () => {
	const csv =
		'Channel ID,Associated URL,Country,Description,Description Language,Tag,Title,Title Language,Channel Visibility\nUCGg,twitter.com/x,BE,Welcome to my channel!,en,cats,Creator Insiders,en,Public\n';
	const r = mapGoogleGroup('youtube.channel', { 'channel.csv': enc(csv) });
	assert.deepEqual(r.profile, {
		name: 'Creator Insiders',
		handle: '@creatorinsiders',
		bio: 'Welcome to my channel!',
		country: 'BE'
	});
});

t('activity: watched/searched, other products ignored, cap + newest kept', () => {
	const recs: unknown[] = [];
	for (let i = 0; i < 1200; i++)
		recs.push({
			header: 'YouTube',
			title: `Watched Video ${i}`,
			titleUrl: `https://www.youtube.com/watch?v=v${i}`,
			time: new Date(Date.UTC(2024, 0, 1) + i * 3600e3).toISOString(),
			products: ['YouTube']
		});
	recs.push({
		header: 'YouTube',
		title: 'Searched for svelte remote functions',
		titleUrl: 'https://www.youtube.com/results?search_query=svelte',
		time: '2024-03-01T10:00:00Z',
		products: ['YouTube']
	});
	recs.push({
		header: 'Search',
		title: 'Searched for something on Google',
		time: '2024-03-01T10:00:00Z',
		products: ['Search']
	});
	recs.push({
		header: 'YouTube',
		title: 'Liked a video',
		time: '2024-03-01T10:00:00Z',
		products: ['YouTube']
	});
	const r = mapGoogleGroup('myactivity.youtube', {
		'Takeout/My Activity/YouTube/MyActivity.json': enc(JSON.stringify(recs))
	});
	const watch = r.items.filter((i) => i.kind === 'watch');
	assert.equal(watch.length, 1000);
	assert.equal(watch[0].title, 'Video 1199'); // newest first
	assert.equal(r.items.filter((i) => i.kind === 'search').length, 1);
	assert.equal(r.skipped, 1); // "Liked a video"
	assert.ok(r.notes[0].includes('1000 most recent'));
});

t('missing files say so instead of guessing', () => {
	for (const g of [
		'youtube.channel',
		'youtube.posts',
		'youtube.comments',
		'youtube.subscriptions',
		'myactivity.youtube'
	]) {
		const r = mapGoogleGroup(g, { 'README.txt': enc('hello') });
		assert.equal(r.items.length, 0);
		assert.equal(r.profile, null);
		assert.match(r.notes[0], /No .* found in this archive/);
	}
	assert.match(mapGoogleGroup('chrome.history', {}).notes[0], /cannot import/);
});
t('header matching is punctuation/case tolerant', () => {
	const csv =
		'channel_id,CHANNEL URL,channel-title\nUC1,https://www.youtube.com/channel/UC1,Tolerant\n';
	assert.equal(
		mapGoogleGroup('youtube.subscriptions', { 'a.csv': enc(csv) }).items[0].title,
		'Tolerant'
	);
});
console.log(`\n${n} tests passed`);
