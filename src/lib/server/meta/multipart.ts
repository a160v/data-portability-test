export interface MultipartPart {
	/** Lower-cased header names. */
	headers: Record<string, string>;
	body: Buffer;
}

const CRLF = Buffer.from('\r\n');
const CRLF2 = Buffer.from('\r\n\r\n');

export class MultipartError extends Error {}

/**
 * Minimal RFC 2387 `multipart/related` parser: just enough for the Data Transfer Project's
 * generic importer, which sends part 1 = JSON metadata, part 2 = the raw file bytes.
 * Works on Buffers so binary content is never decoded.
 */
export function parseMultipartRelated(contentType: string, body: Buffer): MultipartPart[] {
	const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
	const boundary = m?.[1] ?? m?.[2];
	if (!boundary) throw new MultipartError('multipart/related without a boundary parameter');

	const delimiter = Buffer.from(`--${boundary}`);
	const nextDelimiter = Buffer.from(`\r\n--${boundary}`);

	let pos = body.indexOf(delimiter);
	if (pos < 0) throw new MultipartError('boundary not found in body');

	const parts: MultipartPart[] = [];
	for (;;) {
		pos += delimiter.length;
		// "--" right after a delimiter closes the message.
		if (body[pos] === 0x2d && body[pos + 1] === 0x2d) break;
		// Optional transport padding, then the line break after the delimiter.
		while (body[pos] === 0x20 || body[pos] === 0x09) pos++;
		if (body.subarray(pos, pos + 2).equals(CRLF)) pos += 2;
		else throw new MultipartError('malformed boundary line');

		let headerText = '';
		let bodyStart: number;
		if (body.subarray(pos, pos + 2).equals(CRLF)) {
			bodyStart = pos + 2; // a part with no headers at all
		} else {
			const headerEnd = body.indexOf(CRLF2, pos);
			if (headerEnd < 0) throw new MultipartError('part headers are not terminated');
			headerText = body.subarray(pos, headerEnd).toString('utf8');
			bodyStart = headerEnd + CRLF2.length;
		}

		const end = body.indexOf(nextDelimiter, bodyStart);
		if (end < 0) throw new MultipartError('closing boundary not found');

		const headers: Record<string, string> = {};
		for (const line of headerText.split('\r\n')) {
			const i = line.indexOf(':');
			if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
		}
		parts.push({ headers, body: body.subarray(bodyStart, end) });
		pos = end + 2; // now at the next "--boundary"
	}
	return parts;
}
