import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { env } from '#lib/server/env.js';
import {
	MOCK_CLIENT_ID,
	MOCK_GROUPS,
	groupFromMockScope
} from '#lib/server/mock-platform/config.js';
import { createAuthorization } from '#lib/server/mock-platform/platform.js';
import { getProfile } from '#lib/server/chirp/store.js';

/** FormData value as a string ('' for missing or file values). */
const field = (f: FormData, key: string) => {
	const v = f.get(key);
	return typeof v === 'string' ? v : '';
};

/** The platform's own consent screen. In real life this runs on the platform's domain, behind its login. */
function validate(params: URLSearchParams) {
	if (params.get('client_id') !== MOCK_CLIENT_ID) error(400, 'Unknown client_id');
	const redirectUri = params.get('redirect_uri') ?? '';
	// Exact-match registered redirect URIs: never redirect codes to arbitrary URLs.
	if (redirectUri !== `${env.baseUrl}/auth/mock/callback`)
		error(400, `redirect_uri not registered: ${redirectUri}`);
	const groups = (params.get('scope') ?? '').split(/\s+/).filter(Boolean).map(groupFromMockScope);
	const known = groups.filter((g) => MOCK_GROUPS.some((m) => m.id === g));
	if (!known.length) error(400, 'No valid scopes requested');
	return {
		redirectUri,
		groups: known,
		state: params.get('state') ?? '',
		challenge: params.get('code_challenge')
	};
}

export const load: PageServerLoad = ({ url, locals }) => {
	const v = validate(url.searchParams);
	return {
		...v,
		// Whoever is looking at their own Chirp: no made-up persona.
		handle: getProfile(locals.sessionId).handle,
		requested: MOCK_GROUPS.filter((g) => v.groups.includes(g.id))
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const form = await request.formData();
		const v = validate(new URLSearchParams(field(form, 'query')));
		const target = new URL(v.redirectUri);
		target.searchParams.set('state', v.state);

		if (form.get('decision') !== 'allow') {
			target.searchParams.set('error', 'access_denied');
			redirect(303, target, { external: [target.origin] });
		}
		// Partial consent: the user may untick groups. Only what they keep is granted.
		const chosen = form
			.getAll('groups')
			.map(String)
			.filter((g) => v.groups.includes(g));
		if (!chosen.length) {
			target.searchParams.set('error', 'access_denied');
			redirect(303, target, { external: [target.origin] });
		}
		const duration = field(form, 'duration') || 'one-time';
		const code = createAuthorization({
			groups: chosen,
			accessType: duration === 'one-time' ? 'one-time' : 'time-based',
			days: duration === '180' ? 180 : 30,
			redirectUri: v.redirectUri,
			challenge: v.challenge,
			sessionId: locals.sessionId
		});
		target.searchParams.set('code', code);
		redirect(303, target, { external: [target.origin] });
	}
};
