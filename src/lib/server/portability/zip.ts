import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { inflateSync } from 'fflate';

/**
 * A ZIP reader that works from the file's central directory with positional reads, so only the
 * entries asked for are ever read or inflated. A Google archive of YouTube videos holds the video
 * files themselves (gigabytes) next to the small CSVs we want; unzipping it whole in memory, as
 * fflate's unzipSync does, would exhaust the server. Supports ZIP64 (archives over 4 GiB).
 *
 * Untrusted input: sizes are checked against the directory, output buffers are capped at the
 * declared size (a lying entry cannot grow memory), encrypted entries are skipped, and entry
 * names are only ever used as map keys, never as paths.
 */

export interface ZipEntry {
	name: string;
	/** Uncompressed size in bytes, as declared by the directory. */
	size: number;
	compressedSize: number;
	method: number;
	localOffset: number;
	encrypted: boolean;
}

const EOCD = 0x06054b50;
const EOCD64 = 0x06064b50;
const EOCD64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_DIRECTORY_BYTES = 64 * 1024 * 1024;

function readAt(fd: number, position: number, length: number): Buffer {
	const buf = Buffer.alloc(length);
	let done = 0;
	while (done < length) {
		const n = readSync(fd, buf, done, length - done, position + done);
		if (n === 0) throw new Error('Unexpected end of ZIP file');
		done += n;
	}
	return buf;
}

function directory(fd: number): ZipEntry[] {
	const fileSize = fstatSync(fd).size;
	if (fileSize < 22) throw new Error('Not a ZIP file');
	// The end-of-directory record is in the last 22 bytes + up to 64 KiB of archive comment.
	const tail = readAt(
		fd,
		fileSize - Math.min(fileSize, 22 + 0xffff),
		Math.min(fileSize, 22 + 0xffff)
	);
	let end = -1;
	for (let i = tail.length - 22; i >= 0; i--)
		if (tail.readUInt32LE(i) === EOCD) {
			end = i;
			break;
		}
	if (end < 0) throw new Error('Not a ZIP file (no end-of-directory record)');

	let count = tail.readUInt16LE(end + 10);
	let dirSize = tail.readUInt32LE(end + 12);
	let dirOffset = tail.readUInt32LE(end + 16);
	if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) {
		// ZIP64: a locator right before the record points at the real, 64-bit one.
		if (end < 20 || tail.readUInt32LE(end - 20) !== EOCD64_LOCATOR)
			throw new Error('Corrupt ZIP64 archive');
		const record = readAt(fd, Number(tail.readBigUInt64LE(end - 20 + 8)), 56);
		if (record.readUInt32LE(0) !== EOCD64) throw new Error('Corrupt ZIP64 archive');
		count = Number(record.readBigUInt64LE(32));
		dirSize = Number(record.readBigUInt64LE(40));
		dirOffset = Number(record.readBigUInt64LE(48));
	}
	if (dirSize > MAX_DIRECTORY_BYTES || count * 46 > dirSize)
		throw new Error('Corrupt ZIP directory');

	const dir = readAt(fd, dirOffset, dirSize);
	const entries: ZipEntry[] = [];
	let p = 0;
	for (let i = 0; i < count; i++) {
		if (p + 46 > dir.length || dir.readUInt32LE(p) !== CENTRAL)
			throw new Error('Corrupt ZIP directory');
		const flags = dir.readUInt16LE(p + 8);
		const method = dir.readUInt16LE(p + 10);
		let compressedSize = dir.readUInt32LE(p + 20);
		let size = dir.readUInt32LE(p + 24);
		const nameLen = dir.readUInt16LE(p + 28);
		const extraLen = dir.readUInt16LE(p + 30);
		const commentLen = dir.readUInt16LE(p + 32);
		let localOffset = dir.readUInt32LE(p + 42);
		const nameEnd = p + 46 + nameLen;
		if (nameEnd + extraLen > dir.length) throw new Error('Corrupt ZIP directory');

		if (size === 0xffffffff || compressedSize === 0xffffffff || localOffset === 0xffffffff) {
			// 64-bit values live in the ZIP64 extra field, in this order, only for the maxed-out ones.
			for (let q = nameEnd; q + 4 <= nameEnd + extraLen;) {
				const id = dir.readUInt16LE(q);
				const len = dir.readUInt16LE(q + 2);
				if (id === 0x0001) {
					let r = q + 4;
					if (size === 0xffffffff) {
						size = Number(dir.readBigUInt64LE(r));
						r += 8;
					}
					if (compressedSize === 0xffffffff) {
						compressedSize = Number(dir.readBigUInt64LE(r));
						r += 8;
					}
					if (localOffset === 0xffffffff) localOffset = Number(dir.readBigUInt64LE(r));
					break;
				}
				q += 4 + len;
			}
		}
		entries.push({
			name: dir.toString('utf8', p + 46, nameEnd),
			size,
			compressedSize,
			method,
			localOffset,
			encrypted: Boolean(flags & 1)
		});
		p = nameEnd + extraLen + commentLen;
	}
	return entries;
}

/** Every entry in the archive (names and sizes) without reading any of their data. */
export function listZip(path: string): ZipEntry[] {
	const fd = openSync(path, 'r');
	try {
		return directory(fd);
	} finally {
		closeSync(fd);
	}
}

/** Read and inflate only the entries `want` accepts. Names ending in "/" (folders) are skipped. */
export function readZipEntries(
	path: string,
	want: (entry: ZipEntry) => boolean
): Record<string, Uint8Array> {
	const fd = openSync(path, 'r');
	try {
		const out: Record<string, Uint8Array> = {};
		for (const e of directory(fd)) {
			if (e.encrypted || e.name.endsWith('/') || !want(e)) continue;
			if (e.method !== 0 && e.method !== 8) continue; // stored or deflate: all that exists in practice
			const local = readAt(fd, e.localOffset, 30);
			if (local.readUInt32LE(0) !== LOCAL) throw new Error('Corrupt ZIP entry');
			const dataStart = e.localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
			const raw = readAt(fd, dataStart, e.compressedSize);
			if (e.method === 0) {
				out[e.name] = new Uint8Array(raw);
				continue;
			}
			// An output buffer of exactly the declared size caps memory: if the entry really
			// inflates to more, the surplus is dropped and the length check below rejects it.
			const data = inflateSync(raw, { out: new Uint8Array(e.size) });
			if (data.length === e.size) out[e.name] = data;
		}
		return out;
	} finally {
		closeSync(fd);
	}
}
