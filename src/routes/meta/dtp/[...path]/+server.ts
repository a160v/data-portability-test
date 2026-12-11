import type { RequestHandler } from './$types';
import { handleImport } from '#lib/server/meta/importer.js';

/**
 * Adapter endpoint for Meta's Universal (Generic) Adapter: /meta/dtp/media, /blobs, /calendar,
 * /social-posts. A catch-all because the DTP README is inconsistent about an /import prefix.
 */
export const POST: RequestHandler = ({ request, url, params }) =>
	handleImport(request, url, params.path);
