import type { Actions, PageServerLoad } from './$types';
import { env } from '#lib/server/env.js';
import { MOCK_GROUPS } from '#lib/server/mock-platform/config.js';
import { listMockGrants, revokeMockGrant } from '#lib/server/mock-platform/consents.js';

export const load: PageServerLoad = () => ({
	groups: MOCK_GROUPS,
	jobSeconds: env.mock.jobSeconds,
	cooldownSeconds: env.mock.cooldownSeconds,
	grants: listMockGrants()
});

export const actions: Actions = {
	revoke: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (typeof id === 'string') revokeMockGrant(id);
	}
};
