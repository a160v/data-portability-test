import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isProviderId, providerInfo } from '#lib/server/portability/registry.js';

export const load: PageServerLoad = ({ params, url }) => {
	if (!isProviderId(params.provider)) error(404, 'Unknown provider');
	return {
		provider: providerInfo(params.provider),
		denied: url.searchParams.get('denied'),
		preselected: url.searchParams.getAll('groups')
	};
};
