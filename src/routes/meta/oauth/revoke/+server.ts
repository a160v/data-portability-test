import type { RequestHandler } from './$types';
import { revokeEndpoint } from '#lib/server/meta/oauth.js';

/** Meta revokes the user's token here once all their transfers to us are done. */
export const POST: RequestHandler = ({ request, url }) => revokeEndpoint(request, url);
