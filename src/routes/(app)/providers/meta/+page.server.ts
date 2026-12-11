import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import type { SetupInfo } from '#lib/meta/types.js';
import { env } from '#lib/server/env.js';
import { ALL_SCOPES, VERTICALS, VERTICAL_IDS } from '#lib/server/meta/config.js';
import { listMetaGrants, revokeMetaGrant } from '#lib/server/meta/oauth.js';
import { deleteReceivedItems, listItems, summarize, usedBytes } from '#lib/server/meta/store.js';

function isReachableByMeta(base: string) {
	const u = new URL(base);
	const local =
		['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || u.hostname.endsWith('.localhost');
	return u.protocol === 'https:' && !local;
}

export const load: PageServerLoad = ({ locals, url }) => {
	const base = env.baseUrl;
	const setup: SetupInfo = {
		baseUrl: base,
		reachableByMeta: isReachableByMeta(base),
		oauthUrl: `${base}/meta/oauth/authorize`,
		tokenUrl: `${base}/meta/oauth/token`,
		revokeUrl: `${base}/meta/oauth/revoke`,
		adapterEndpoint: `${base}/meta/dtp/`,
		scopes: ALL_SCOPES,
		clientId: env.meta.clientId,
		clientSecretSet: Boolean(env.meta.clientSecret),
		redirectUriCount: env.meta.redirectUris.length,
		appId: env.meta.appId,
		serviceId: env.meta.serviceId,
		contactEmail: env.meta.contactEmail,
		privacyUrl: `${base}/privacy`,
		securityUrl: `${base}/security`
	};
	return {
		setup,
		verticals: VERTICAL_IDS.map((id) => ({ id, ...VERTICALS[id] })),
		grants: listMetaGrants(locals.sessionId),
		items: listItems(locals.sessionId),
		summary: summarize(locals.sessionId),
		usedBytes: usedBytes(locals.sessionId),
		quotaBytes: env.meta.quotaBytes,
		retentionHours: env.archiveTtlHours,
		simulator: env.meta.simulator,
		returnUri: `${base}/providers/meta?from=meta`,
		returnedFromMeta: url.searchParams.get('from') === 'meta'
	};
};

export const actions: Actions = {
	/** The user withdraws permission: Meta's next call gets `session_invalidated`. */
	revoke: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (typeof id !== 'string' || !id) return fail(400, { message: 'Missing grant id' });
		revokeMetaGrant(locals.sessionId, id);
		return { revoked: id };
	},
	deleteData: ({ locals }) => {
		deleteReceivedItems(locals.sessionId);
		return { deleted: true };
	}
};
