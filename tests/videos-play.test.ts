import assert from 'node:assert/strict';
import { mapGoogleGroup } from '../src/lib/server/chirp/google-mapping.ts';

const enc = (s: string) => new TextEncoder().encode(s);
let n = 0;
const t = (name: string, fn: () => void) => {
	fn();
	n++;
	console.log('ok -', name);
};

const videosCsv = [
	'Video ID,Approx Duration (ms),Video Audio Language,Video Category,Video Description (Original),Video Description (Original) Language,Channel ID,Tag,Tag,Video Title (Original),Video Title (Original) Language,Thumbnail URL,Privacy,Video State,Video Create Timestamp,Video Publish Timestamp',
	'pRXlrbuLZek,83000,en,Film,"A fun video,\nwith a [second line]",en,UCGg-UqjRgzhYDPJMr-9HXCg,fun,fail,New Funny Videos 2023,en,https://i.ytimg.com/vi/pRXlrbuLZek/hqdefault.jpg,Public,Processed,2023-07-17T17:52:49+00:00,2023-07-17T18:52:49+00:00',
	'secretVid01,1000,en,Film,hidden,en,UCGg,x,,Private thing,en,,Private,Processed,2023-01-01T00:00:00+00:00,',
	'unlisted002,1000,en,Film,hidden,en,UCGg,x,,Unlisted thing,en,,Unlisted,Processed,2023-01-01T00:00:00+00:00,',
	',1,en,,,,,,,No id,,,Public,,,',
	'../../etc,1,en,,,,,,,Bad id,,,Public,,,'
].join('\n');
const recordingCsv =
	'Video ID,Video Recording Address,Video Recording Country,Video Recording Date,Video Recording Latitude,Video Recording Longitude,Place ID\npRXlrbuLZek,"1 Main St, Springfield",US,2023-07-01,40.1,-75.2,ChIJxyz\n';
const textCsv =
	'Video ID,Create Time,Title Text Segments,Description Text Segments,Update Time\npRXlrbuLZek,2023-07-17T17:52:49+00:00,"[{""text"":""New Funny ""},{""text"":""Videos""}]","{""text"":""segmented description""}",2023-07-18T00:00:00+00:00\n';
const stickersCsv =
	'Video Interactions ID,Creation Time,Interaction Type,Channel Mention Channel ID,Video Link Video ID\npRXlrbuLZek,2023-07-17T19:00:00+00:00,VIDEO_LINK,,abcdefghijk\n';
const collabCsv =
	'Video ID,Brand Collaboration Channel ID,Consent Time\npRXlrbuLZek,UCbrand,2023-07-17T20:00:00+00:00\n';

const archive = {
	'Takeout/YouTube and YouTube Music/videos/video metadata/videos.csv': enc(videosCsv),
	'Takeout/YouTube and YouTube Music/videos/video metadata/video recordings.csv': enc(recordingCsv),
	'Takeout/YouTube and YouTube Music/videos/video metadata/video texts.csv': enc(textCsv),
	'Takeout/YouTube and YouTube Music/videos/video metadata/video stickers.csv': enc(stickersCsv),
	'Takeout/YouTube and YouTube Music/videos/video metadata/collab.csv': enc(collabCsv)
};

t('videos: public only, merged by id, all columns kept', () => {
	const r = mapGoogleGroup('youtube.public_videos', archive);
	assert.equal(r.items.length, 1);
	const v = r.items[0];
	assert.equal(v.kind, 'video');
	assert.equal(v.sourceKey, 'yt:video:pRXlrbuLZek');
	assert.equal(v.title, 'New Funny Videos 2023');
	assert.equal(v.body, 'A fun video,\nwith a [second line]');
	assert.equal(v.url, 'https://www.youtube.com/watch?v=pRXlrbuLZek');
	assert.equal(v.time, '2023-07-17T18:52:49.000Z');
	assert.equal(v.meta!['Duration'], '1:23');
	assert.equal(v.meta!['Approx Duration (ms)'], '83000');
	assert.equal(v.meta!['Video Category'], 'Film');
	assert.deepEqual(v.meta!['Tag'], ['fun', 'fail']);
	assert.equal(v.meta!['Thumbnail URL'], 'https://i.ytimg.com/vi/pRXlrbuLZek/hqdefault.jpg');
	assert.equal(v.meta!['Privacy'], 'Public');
	assert.equal(v.meta!['Recording · Video Recording Country'], 'US');
	assert.equal(v.meta!['Recording · Video Recording Address'], '1 Main St, Springfield');
	assert.equal(v.meta!['Recording · Place ID'], 'ChIJxyz');
	assert.equal(v.meta!['Text · Title Text Segments'], 'New Funny Videos');
	assert.equal(v.meta!['Text · Description Text Segments'], 'segmented description');
	assert.equal(v.meta!['Sticker · Interaction Type'], 'VIDEO_LINK');
	assert.equal(v.meta!['Sticker · Video Link Video ID'], 'abcdefghijk');
	assert.equal(v.meta!['Collaboration · Brand Collaboration Channel ID'], 'UCbrand');
	assert.equal(r.skipped, 2); // no id, and an id that is not an id
	assert.ok(r.notes.some((x) => /2 private or unlisted videos were left out/.test(x)));
	assert.ok(r.notes.some((x) => /stay on YouTube/.test(x)));
});

t('videos: one video over several rows is one item', () => {
	const csv =
		'Video ID,Video Title (Original),Tag,Privacy\nAAAAAAAAAAA,Same,one,Public\nAAAAAAAAAAA,Same,two,Public\n';
	const r = mapGoogleGroup('youtube.public_videos', { 'v.csv': enc(csv) });
	assert.equal(r.items.length, 1);
	assert.deepEqual(r.items[0].meta!['Tag'], ['one', 'two']);
});

t('videos: no privacy column keeps the row (the scope itself is public-only)', () => {
	const r = mapGoogleGroup('youtube.public_videos', {
		'v.csv': enc('Video ID,Video Title (Original)\nBBBBBBBBBBB,No privacy column\n')
	});
	assert.equal(r.items.length, 1);
});

t('videos: huge description and tag list are capped', () => {
	const tags = Array.from({ length: 200 }, (_, i) => `tag${i}`);
	const csv = `Video ID,Video Title (Original),Video Description (Original),${tags.map(() => 'Tag').join(',')}\nCCCCCCCCCCC,Big,${'x'.repeat(50000)},${tags.join(',')}\n`;
	const r = mapGoogleGroup('youtube.public_videos', { 'v.csv': enc(csv) });
	const v = r.items[0];
	assert.ok(v.body!.length <= 4000);
	assert.ok((v.meta!['Tag'] as string[]).length <= 50);
	assert.ok(JSON.stringify(v.meta).length < 24000);
});

t('videos: missing file says so; videos mapper ignores unrelated CSVs', () => {
	assert.match(
		mapGoogleGroup('youtube.public_videos', { 'a.csv': enc('Channel ID,Channel Title\nUC1,x\n') })
			.notes[0],
		/No videos file found/
	);
});

// ---------- Play ----------
const library = JSON.stringify([
	{
		libraryDoc: {
			doc: {
				documentType: 'Android Apps',
				title: 'Maps',
				docid: { backendDocId: 'com.google.android.apps.maps' }
			},
			acquisitionTime: '2019-05-01T10:00:00Z'
		}
	},
	{
		libraryDoc: {
			doc: { documentType: 'Book', title: 'Dune' },
			acquisitionTime: '2020-01-02T00:00:00Z'
		}
	},
	{
		libraryDoc: {
			doc: JSON.stringify({ documentType: 'Movie', title: 'Doc as string' }),
			acquisitionTime: '2021-03-04T00:00:00Z'
		}
	},
	{ libraryDoc: { doc: { documentType: 'Album', title: '<script>alert(1)</script>' } } },
	{ libraryDoc: { doc: { documentType: 'Book' } } },
	{ nothing: 'here' }
]);

t('play library: wrapped records found, urls are store urls, titles kept as text', () => {
	const r = mapGoogleGroup('play.library', {
		'Takeout/Google Play Store/Library.json': enc(library)
	});
	assert.equal(r.items.length, 4);
	const maps = r.items.find((i) => i.title === 'Maps')!;
	assert.equal(maps.kind, 'library');
	assert.equal(
		maps.url,
		'https://play.google.com/store/apps/details?id=com.google.android.apps.maps'
	);
	assert.equal(maps.meta!['Type'], 'Android Apps');
	assert.equal(maps.meta!['Source'], 'In your library');
	assert.equal(maps.time, '2019-05-01T10:00:00.000Z');
	const dune = r.items.find((i) => i.title === 'Dune')!;
	assert.match(dune.url!, /^https:\/\/play\.google\.com\/store\/search\?q=Dune&c=books$/);
	assert.ok(r.items.find((i) => i.title === 'Doc as string'));
	const xss = r.items.find((i) => i.title?.startsWith('<script>'))!;
	assert.match(xss.url!, /^https:\/\/play\.google\.com\/store\/search\?q=%3Cscript%3E/);
	assert.equal(r.skipped, 0);
});

t('play library: unwrapped records (fields exactly as documented) work too', () => {
	const r = mapGoogleGroup('play.library', {
		'Library.json': enc(
			JSON.stringify([
				{
					doc: { title: 'Plain', documentType: 'Android Apps' },
					acquisitionTime: '2022-02-02T00:00:00Z'
				}
			])
		)
	});
	assert.equal(r.items.length, 1);
	assert.equal(r.items[0].title, 'Plain');
});

t('play installs: device details are NOT copied', () => {
	const json = JSON.stringify([
		{
			install: {
				doc: { documentType: 'Android Apps', title: 'Chat' },
				deviceAttribute: {
					manufacturer: 'Acme',
					model: 'Pixel 9',
					carrierName: 'TelCo',
					deviceId: 'abc123'
				},
				firstInstallationTime: '2020-01-01T00:00:00Z',
				lastUpdateTime: '2024-01-01T00:00:00Z'
			}
		}
	]);
	const r = mapGoogleGroup('play.installs', { 'Installs.json': enc(json) });
	assert.equal(r.items.length, 1);
	const all = JSON.stringify(r.items[0]);
	assert.ok(!/Pixel|Acme|TelCo|abc123/.test(all), all);
	assert.equal(r.items[0].meta!['First installed'], '2020-01-01T00:00:00.000Z');
	assert.equal(r.items[0].meta!['Source'], 'Installed app');
});

t('play purchases: price kept, payment method / purchaser / gift are NOT copied', () => {
	const json = JSON.stringify([
		{
			purchaseHistory: {
				doc: { documentType: 'Book', title: 'Neuromancer' },
				invoicePrice: '€9.99',
				purchaseState: 'PURCHASED',
				purchaserName: 'Alex Family',
				paymentMethodTitle: 'Visa 4242',
				purchaseTime: '2021-06-01T12:00:00Z',
				userCountry: 'DE',
				userLanguageCode: 'de',
				giftInfo: { senderName: 'Bob', recipientEmail: 'x@example.com', message: 'Happy birthday' }
			}
		}
	]);
	const r = mapGoogleGroup('play.purchases', { 'Purchases.json': enc(json) });
	const it = r.items[0];
	assert.equal(it.meta!['Price'], '€9.99');
	assert.equal(it.body, 'Book · €9.99');
	assert.equal(it.time, '2021-06-01T12:00:00.000Z');
	const all = JSON.stringify(it);
	assert.ok(!/Alex Family|4242|Bob|example\.com|birthday/.test(all), all);
});

t('play subscriptions: state/dates/price kept, change history not copied', () => {
	const json = JSON.stringify([
		{
			subscription: {
				doc: { documentType: 'Android Apps', title: 'Pro plan' },
				expirationDate: '2026-01-01T00:00:00Z',
				renewalDate: '2025-12-01T00:00:00Z',
				pricing: { price: '4.99 USD', period: 'P1M' },
				userChangeRecord: [{ change: 'CANCELLED', reason: 'too expensive' }],
				state: 'ACTIVE'
			}
		}
	]);
	const r = mapGoogleGroup('play.subscriptions', { 'Subscriptions.json': enc(json) });
	const it = r.items[0];
	assert.equal(it.meta!['Status'], 'ACTIVE');
	assert.equal(it.meta!['Renews'], '2025-12-01T00:00:00.000Z');
	assert.match(String(it.meta!['Price']), /4\.99 USD/);
	assert.ok(!/too expensive|CANCELLED/.test(JSON.stringify(it)));
});

t('play: no json file / not play json says so', () => {
	assert.match(
		mapGoogleGroup('play.library', { 'x.txt': enc('hi') }).notes[0],
		/No Play library file/
	);
	assert.match(
		mapGoogleGroup('play.purchases', { 'a.json': enc('{"hello":"world"}') }).notes[0],
		/No Play purchases file/
	);
	assert.match(
		mapGoogleGroup('play.installs', { 'a.json': enc('not json') }).notes[0],
		/No Play installs file/
	);
});

t('play: deeply nested / hostile json does not blow up', () => {
	let deep: unknown = { doc: { title: 'deep' } };
	for (let i = 0; i < 5000; i++) deep = { a: deep };
	const r = mapGoogleGroup('play.library', { 'a.json': enc(JSON.stringify([deep])) });
	assert.equal(r.items.length, 0);
});

console.log(`\n${n} tests passed`);
