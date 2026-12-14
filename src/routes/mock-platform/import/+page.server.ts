import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { ACTIVITY_PERIODS, IMPORT_CATEGORIES, IMPORT_GROUPS } from '#lib/chirp/catalog.js';
import { createImport, latestImport, rangeFor } from '#lib/server/chirp/imports.js';
import { coveredGroups, markGrantRevoked } from '#lib/server/portability/grants.js';
import { resetGrant } from '#lib/server/portability/jobs.js';
import { getProvider, providerInfo } from '#lib/server/portability/registry.js';

/** Step 1 of "bring my content to Chirp": choose what to bring, then go to Google's consent screen. */
export const load: PageServerLoad = ({ locals, url }) => {
	const google = providerInfo('google');
	const sensitivity = new Map(google.resourceGroups.map((g) => [g.id, g.sensitivity]));
	const covered = coveredGroups(locals.sessionId, 'google');
	const latest = latestImport(locals.sessionId);
	return {
		available: google.available,
		unavailableReason: google.unavailableReason ?? null,
		manageUrl: google.manageConsentUrl ?? 'https://myaccount.google.com/connections',
		redirectUri: google.redirectUri ?? '',
		categories: IMPORT_CATEGORIES.map((c) => ({
			...c,
			sensitivity: sensitivity.get(c.group) ?? 'sensitive',
			// Google still holds a permission this app asked for earlier: it is reset before asking again.
			alreadyAllowed: covered.has(c.group)
		})),
		periods: ACTIVITY_PERIODS.map(({ id, label }) => ({ id, label })),
		inProgress: latest?.status === 'collecting' ? latest.id : null,
		denied: url.searchParams.get('denied'),
		problem: url.searchParams.get('problem'),
		detail: url.searchParams.get('detail')
	};
};

/** One shape for every failure, so the page can read each field without checking which one it got. */
const refuse = (status: number, error: string, groups: string[], needsRemoval = false) =>
	fail(status, { error, groups, needsRemoval });

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const sid = locals.sessionId;
		const form = await request.formData();
		const picked = form.getAll('groups');
		const groups = IMPORT_GROUPS.filter((g) => picked.includes(g)); // known groups only
		const periodRaw = form.get('period');
		const period = ACTIVITY_PERIODS.find((p) => p.id === periodRaw)?.id ?? '12m';
		if (!groups.length)
			return refuse(400, 'Pick at least one kind of content to bring over.', groups);

		const provider = getProvider('google', sid);
		if (!provider.available)
			return refuse(400, provider.unavailableReason ?? 'Google is not set up in this app.', groups);
		const problems = (provider.preflight?.(groups) ?? []).filter((i) => i.level === 'error');
		if (problems.length)
			return refuse(
				400,
				`Google would reject this request: ${problems.map((p) => p.message).join(' ')}`,
				groups
			);

		// Google refuses a consent request for scopes this app already holds ("Error 400:
		// invalid_request", incremental auth not allowed), and authorization:reset withdraws all of
		// the app's permissions at once. So an overlapping earlier grant is reset first.
		const covered = coveredGroups(sid, 'google');
		const overlapping = new Set(groups.filter((g) => covered.has(g)).map((g) => covered.get(g)!));
		if (overlapping.size) {
			let atGoogle = true;
			try {
				for (const id of overlapping) atGoogle = (await resetGrant(id, sid)).atProvider && atGoogle;
			} catch (e) {
				return refuse(
					502,
					`Could not withdraw the earlier permission at Google: ${e instanceof Error ? e.message : String(e)}`,
					groups
				);
			}
			// Google forgot every permission of this app, so no earlier grant is good any more.
			for (const id of new Set(covered.values())) markGrantRevoked(id);
			if (!atGoogle)
				return refuse(
					409,
					'An earlier permission could not be withdrawn at Google, because its access has already expired. Remove this app at Google (link below), then press the button again.',
					groups,
					true
				);
		}

		const range = groups.includes('myactivity.youtube') ? rangeFor(period) : null;
		const imp = createImport(sid, groups, range);
		const query = new URLSearchParams();
		for (const g of groups) query.append('groups', g);
		query.set('import', imp.id);
		if (range?.start) query.set('start', range.start.slice(0, 10));
		redirect(303, `/auth/google/start?${query}`);
	}
};
