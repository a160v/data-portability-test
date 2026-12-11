import type { PageServerLoad } from './$types';
import { PROVIDER_IDS, providerInfo } from '#lib/server/portability/registry.js';

export const load: PageServerLoad = () => ({
	providers: PROVIDER_IDS.map(providerInfo)
});
