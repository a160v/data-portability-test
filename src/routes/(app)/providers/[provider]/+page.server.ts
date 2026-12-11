import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { listGrants } from '#lib/server/portability/grants.js';
import { isProviderId, providerInfo } from '#lib/server/portability/registry.js';

export const load: PageServerLoad = ({ params, url, locals }) => {
	if (!isProviderId(params.provider)) error(404, 'Unknown provider');
	const provider = providerInfo(params.provider);

	// Groups an active local grant already covers. Only matters for providers that refuse a repeat
	// of scopes the user already granted. A grant counts until it is revoked or its consent expires,
	// even if its access token is long dead: the provider still holds it.
	const now = Date.now();
	const alreadyGranted = provider.incrementalAuthNote
		? [
				...new Set(
					listGrants(locals.sessionId)
						.filter(
							(g) =>
								g.provider === provider.id && !g.revokedAt && (!g.expiresAt || g.expiresAt > now)
						)
						.flatMap((g) => [...g.oneTime, ...g.timeBased])
				)
			]
		: [];

	return {
		provider,
		alreadyGranted,
		denied: url.searchParams.get('denied'),
		preselected: url.searchParams.getAll('groups')
	};
};
