import type { Actions, PageServerLoad } from './$types';
import { MOCK_GROUPS } from '#lib/server/mock-platform/config.js';
import { listMockGrants, revokeMockGrant } from '#lib/server/mock-platform/consents.js';
import {
	PROFILE,
	getActivity,
	getComments,
	getConversations,
	getFollowers,
	getFollowing,
	getPosts
} from '#lib/server/mock-platform/content.js';

/** The user-facing Chirp profile. The technical view lives at /mock-platform/developers. */
export const load: PageServerLoad = () => ({
	profile: PROFILE,
	posts: getPosts().map((p) => ({
		...p,
		imageUrl: p.scene ? `/mock-platform/media/${p.id}` : null
	})),
	comments: getComments(),
	conversations: getConversations(),
	followers: getFollowers(),
	following: getFollowing(),
	activity: getActivity(),
	grants: listMockGrants(),
	groupLabels: Object.fromEntries(MOCK_GROUPS.map((g) => [g.id, g.label]))
});

export const actions: Actions = {
	revoke: async ({ request }) => {
		const id = (await request.formData()).get('id');
		if (typeof id === 'string') revokeMockGrant(id);
	}
};
