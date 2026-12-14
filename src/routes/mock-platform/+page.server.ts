import type { Actions, PageServerLoad } from './$types';
import { env } from '#lib/server/env.js';
import { MOCK_GROUPS } from '#lib/server/mock-platform/config.js';
import { listMockGrants, revokeMockGrant } from '#lib/server/mock-platform/consents.js';
import {
	countItems,
	deleteChirpContent,
	getProfile,
	listItems,
	purgeAt
} from '#lib/server/chirp/store.js';

/**
 * The user-facing Chirp profile. The technical view lives at /mock-platform/developers.
 * Nothing here is made up: a new user's Chirp is empty until they bring content over.
 */
export const load: PageServerLoad = ({ locals, url }) => {
	const sid = locals.sessionId;
	const counts = countItems(sid);
	const profile = getProfile(sid);
	return {
		profile,
		counts,
		empty: !profile.imported && Object.values(counts).every((n) => n === 0),
		posts: listItems(sid, 'post').map((p) => ({
			...p,
			imageUrl: p.hasImage ? `/mock-platform/media/${p.id}` : null
		})),
		videos: listItems(sid, 'video'),
		library: listItems(sid, 'library'),
		comments: listItems(sid, 'comment'),
		following: listItems(sid, 'following'),
		watch: listItems(sid, 'watch'),
		search: listItems(sid, 'search'),
		grants: listMockGrants(sid),
		groupLabels: Object.fromEntries(MOCK_GROUPS.map((g) => [g.id, g.label])),
		purgeAt: purgeAt(sid),
		retentionHours: env.archiveTtlHours,
		imported: Number(url.searchParams.get('imported')) || null
	};
};

export const actions: Actions = {
	revoke: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (typeof id === 'string') revokeMockGrant(id, locals.sessionId);
	},
	deleteContent: ({ locals }) => {
		deleteChirpContent(locals.sessionId);
	}
};
