import { error } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { db } from '#lib/server/db.js';
import { observeOrigin } from '#lib/server/env.js';
import { resolveSession } from '#lib/server/session.js';
import { startPoller } from '#lib/server/portability/poller.js';
import { purgeExpiredArchives } from '#lib/server/portability/archive.js';
import { purgeExpiredMetaData } from '#lib/server/meta/store.js';
import { purgeExpiredChirpData } from '#lib/server/chirp/store.js';

export const init: ServerInit = () => {
	db(); // run migrations
	purgeExpiredArchives();
	purgeExpiredMetaData();
	purgeExpiredChirpData();
	startPoller();
};

/**
 * Endpoints called server-to-server (by Chirp's own client, or by Meta's transfer worker): they
 * authenticate with a bearer token, client secret or signature, have no app session cookie, and
 * send no browser `Origin` header.
 */
const MACHINE_ROUTES = [
	'/mock-platform/v1/',
	'/mock-platform/oauth/token',
	'/mock-platform/archives/',
	'/meta/oauth/token',
	'/meta/oauth/revoke',
	'/meta/dtp/'
];

/** What a browser can send cross-site without a CORS preflight (same list as SvelteKit's own check). */
const SIMPLE_FORM_TYPES = new Set([
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain',
	'text/ping'
]);

export const handle: Handle = async ({ event, resolve }) => {
	const p = event.url.pathname;
	const machineRoute = MACHINE_ROUTES.some((r) => p.startsWith(r));

	// CSRF. SvelteKit's built-in origin check is switched off in vite.config.ts
	// (csrf.trustedOrigins ['*']) because it can't exempt single routes, and it rejects
	// token requests from Meta's servers, which have no Origin header. Production only: in
	// `vite dev` Kit skips the check, so this bug would only appear once deployed. This is
	// the same rule as Kit's (form-like POST/PUT/PATCH/DELETE must come from our own
	// origin), minus the machine routes above.
	if (!machineRoute && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(event.request.method)) {
		const type = event.request.headers.get('content-type');
		const essence = type?.split(';')[0].trim().toLowerCase();
		const formLike = !essence || SIMPLE_FORM_TYPES.has(essence);
		if (formLike && event.request.headers.get('origin') !== event.url.origin)
			error(403, `Cross-site ${event.request.method} form submissions are forbidden`);
	}

	if (!machineRoute) {
		observeOrigin(event.url.origin);
		event.locals.sessionId = resolveSession(event.cookies, event.url.protocol === 'https:');
	}
	return resolve(event);
};
