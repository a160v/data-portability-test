import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { coveredGroups } from '#lib/server/portability/grants.js';
import { getProvider, isProviderId, providerInfo } from '#lib/server/portability/registry.js';

export const load: PageServerLoad = ({ params, url, locals }) => {
	if (!isProviderId(params.provider)) error(404, 'Unknown provider');
	const provider = providerInfo(params.provider);
	const preselected = url.searchParams.getAll('groups');

	// Groups an active local grant already covers. Only matters for providers that refuse a repeat
	// of scopes the user already granted (see coveredGroups for what "active" means).
	const alreadyGranted = provider.incrementalAuthNote
		? [...coveredGroups(locals.sessionId, provider.id).keys()]
		: [];

	// Problems the provider would reject on its own error page, found before the user leaves.
	const known = new Set(provider.resourceGroups.map((g) => g.id));
	const probe = preselected.filter((g) => known.has(g));
	const issues = provider.available
		? (getProvider(provider.id, locals.sessionId).preflight?.(
				probe.length ? probe : provider.resourceGroups.slice(0, 1).map((g) => g.id)
			) ?? [])
		: [];

	return {
		provider,
		alreadyGranted,
		issues,
		denied: url.searchParams.get('denied'),
		// ?problem=exchange&detail=…: the provider recorded consent but the token request failed.
		problem: url.searchParams.get('problem'),
		detail: (url.searchParams.get('detail') ?? '').slice(0, 300),
		// ?covered=a,b: start skipped everything because a grant already covers it.
		covered: (url.searchParams.get('covered') ?? '').split(',').filter((g) => known.has(g)),
		preselected
	};
};
