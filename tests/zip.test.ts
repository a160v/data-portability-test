import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, deflateSync, strToU8 } from 'fflate';
import { listZip, readZipEntries } from '../src/lib/server/portability/zip.ts';

const dir = mkdtempSync(join(tmpdir(), 'ziptest-'));
let n = 0;
const test = (name: string, fn: () => void) => {
	try {
		fn();
		n++;
		console.log('ok  ', name);
	} catch (e) {
		console.error('FAIL', name, e);
		process.exitCode = 1;
	}
};

// --- a normal archive, with a "video" that must never be inflated ---
const video = new Uint8Array(30 * 1024 * 1024).map((_, i) => (i * 2654435761) >>> 24);
const normal = zipSync({
	'Takeout/YouTube/videos.csv': [
		strToU8('Video ID,Video Title (Original)\nabc,Hello, "world"\n'),
		{ level: 6 }
	],
	'Takeout/YouTube/notes.txt': [strToU8('stored as is'), { level: 0 }],
	'Takeout/YouTube/clip.mp4': [video, { level: 0 }],
	'Takeout/empty/': new Uint8Array(0)
});
const p1 = join(dir, 'normal.zip');
writeFileSync(p1, normal);

test('lists every entry without reading data', () => {
	const e = listZip(p1);
	assert.deepEqual(e.map((x) => x.name).sort(), [
		'Takeout/YouTube/clip.mp4',
		'Takeout/YouTube/notes.txt',
		'Takeout/YouTube/videos.csv',
		'Takeout/empty/'
	]);
	assert.equal(e.find((x) => x.name.endsWith('clip.mp4'))!.size, video.length);
});

test('reads only wanted entries (deflate and stored)', () => {
	const asked: string[] = [];
	const out = readZipEntries(p1, (e) => {
		asked.push(e.name);
		return !e.name.endsWith('.mp4');
	});
	assert.deepEqual(Object.keys(out).sort(), [
		'Takeout/YouTube/notes.txt',
		'Takeout/YouTube/videos.csv'
	]);
	assert.equal(new TextDecoder().decode(out['Takeout/YouTube/notes.txt']), 'stored as is');
	assert.match(new TextDecoder().decode(out['Takeout/YouTube/videos.csv']), /Hello, "world"/);
	assert.ok(!asked.includes('Takeout/empty/'), 'folders are not offered');
});

test('does not read the video when it is not wanted', () => {
	const before = process.memoryUsage().arrayBuffers;
	readZipEntries(p1, (e) => e.name.endsWith('.csv'));
	const grew = process.memoryUsage().arrayBuffers - before;
	assert.ok(grew < 5 * 1024 * 1024, `arrayBuffers grew by ${grew}`);
});

test('archive comment after the end record', () => {
	const p = join(dir, 'comment.zip');
	const b = Buffer.from(normal);
	// add a 40 byte comment: patch comment length (last 2 bytes of the 22-byte EOCD)
	const eocd = b.length - 22;
	const withComment = Buffer.concat([b, Buffer.alloc(40, 0x41)]);
	withComment.writeUInt16LE(40, eocd + 20);
	writeFileSync(p, withComment);
	assert.equal(listZip(p).length, 4);
});

test('not a zip is an error, not a crash', () => {
	const p = join(dir, 'junk.zip');
	writeFileSync(
		p,
		Buffer.from('this is not a zip file at all, just text, long enough to pass 22 bytes')
	);
	assert.throws(() => listZip(p), /Not a ZIP/);
	const tiny = join(dir, 'tiny.zip');
	writeFileSync(tiny, 'x');
	assert.throws(() => listZip(tiny), /Not a ZIP/);
});

test('truncated file is an error', () => {
	const p = join(dir, 'cut.zip');
	writeFileSync(p, Buffer.from(normal).subarray(0, normal.length - 30));
	assert.throws(() => listZip(p));
});

test('an entry that inflates to more than it declares is capped, not grown', () => {
	// Hand-build a one-entry zip whose directory says size=10 but the deflate stream holds 1 MB.
	const payload = new Uint8Array(1024 * 1024).fill(65);
	const raw = deflateSync(payload);
	const name = Buffer.from('bomb.txt');
	const local = Buffer.alloc(30);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(8, 8);
	local.writeUInt16LE(name.length, 26);
	const central = Buffer.alloc(46);
	central.writeUInt32LE(0x02014b50, 0);
	central.writeUInt16LE(8, 10);
	central.writeUInt32LE(raw.length, 20);
	central.writeUInt32LE(10, 24);
	central.writeUInt16LE(name.length, 28);
	central.writeUInt32LE(0, 42);
	const dirOff = local.length + name.length + raw.length;
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(1, 8);
	eocd.writeUInt16LE(1, 10);
	eocd.writeUInt32LE(central.length + name.length, 12);
	eocd.writeUInt32LE(dirOff, 16);
	const p = join(dir, 'bomb.zip');
	writeFileSync(p, Buffer.concat([local, name, Buffer.from(raw), central, name, eocd]));
	const out = readZipEntries(p, () => true);
	const got = out['bomb.txt'];
	assert.ok(!got || got.length <= 10, `got ${got?.length} bytes`);
});

test('entry shorter than declared is dropped', () => {
	const payload = strToU8('short');
	const raw = deflateSync(payload);
	const name = Buffer.from('lie.txt');
	const local = Buffer.alloc(30);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(8, 8);
	local.writeUInt16LE(name.length, 26);
	const central = Buffer.alloc(46);
	central.writeUInt32LE(0x02014b50, 0);
	central.writeUInt16LE(8, 10);
	central.writeUInt32LE(raw.length, 20);
	central.writeUInt32LE(500, 24);
	central.writeUInt16LE(name.length, 28);
	const dirOff = local.length + name.length + raw.length;
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(1, 8);
	eocd.writeUInt16LE(1, 10);
	eocd.writeUInt32LE(central.length + name.length, 12);
	eocd.writeUInt32LE(dirOff, 16);
	const p = join(dir, 'lie.zip');
	writeFileSync(p, Buffer.concat([local, name, Buffer.from(raw), central, name, eocd]));
	assert.deepEqual(Object.keys(readZipEntries(p, () => true)), []);
});

test('zip64: sizes and offset in the extra field, end record via locator', () => {
	const content = strToU8('Video ID,Video Title (Original)\nz64,Big archive\n');
	const name = Buffer.from('Takeout/videos.csv');
	const local = Buffer.alloc(30);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(name.length, 26); // method 0 (stored)
	const localBlock = Buffer.concat([local, name, Buffer.from(content)]);

	const extra = Buffer.alloc(4 + 24);
	extra.writeUInt16LE(0x0001, 0);
	extra.writeUInt16LE(24, 2);
	extra.writeBigUInt64LE(BigInt(content.length), 4); // uncompressed
	extra.writeBigUInt64LE(BigInt(content.length), 12); // compressed
	extra.writeBigUInt64LE(0n, 20); // local offset
	const central = Buffer.alloc(46);
	central.writeUInt32LE(0x02014b50, 0);
	central.writeUInt32LE(0xffffffff, 20);
	central.writeUInt32LE(0xffffffff, 24);
	central.writeUInt16LE(name.length, 28);
	central.writeUInt16LE(extra.length, 30);
	central.writeUInt32LE(0xffffffff, 42);
	const centralBlock = Buffer.concat([central, name, extra]);

	const dirOff = localBlock.length;
	const rec64 = Buffer.alloc(56);
	rec64.writeUInt32LE(0x06064b50, 0);
	rec64.writeBigUInt64LE(44n, 4);
	rec64.writeBigUInt64LE(1n, 24);
	rec64.writeBigUInt64LE(1n, 32);
	rec64.writeBigUInt64LE(BigInt(centralBlock.length), 40);
	rec64.writeBigUInt64LE(BigInt(dirOff), 48);
	const loc = Buffer.alloc(20);
	loc.writeUInt32LE(0x07064b50, 0);
	loc.writeBigUInt64LE(BigInt(dirOff + centralBlock.length), 8);
	loc.writeUInt32LE(1, 16);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(0xffff, 8);
	eocd.writeUInt16LE(0xffff, 10);
	eocd.writeUInt32LE(0xffffffff, 12);
	eocd.writeUInt32LE(0xffffffff, 16);
	const p = join(dir, 'zip64.zip');
	writeFileSync(p, Buffer.concat([localBlock, centralBlock, rec64, loc, eocd]));

	const e = listZip(p);
	assert.equal(e.length, 1);
	assert.equal(e[0].size, content.length);
	const out = readZipEntries(p, () => true);
	assert.match(new TextDecoder().decode(out['Takeout/videos.csv']), /Big archive/);
});

test('encrypted entries are skipped', () => {
	const b = Buffer.from(zipSync({ 'a.txt': strToU8('secret') }));
	// set the "encrypted" bit in the central directory flags
	const cd = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
	b.writeUInt16LE(b.readUInt16LE(cd + 8) | 1, cd + 8);
	const p = join(dir, 'enc.zip');
	writeFileSync(p, b);
	assert.deepEqual(Object.keys(readZipEntries(p, () => true)), []);
});

console.log(n, 'passed');
