import type { RequestHandler } from './$types';
import { tokenEndpoint } from '#lib/server/meta/oauth.js';

/** Meta's worker exchanges codes and refresh tokens here. Server-to-server: no session cookie, no Origin header. */
export const POST: RequestHandler = ({ request, url }) => tokenEndpoint(request, url);
