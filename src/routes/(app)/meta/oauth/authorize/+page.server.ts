import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { env } from '#lib/server/env.js';
import { VERTICALS, verticalForScope } from '#lib/server/meta/config.js';
import { createAuthorization, parseAuthorizeRequest } from '#lib/server/meta/oauth.js';

/** Send the user back to the OAuth client (Meta) with a code or an error. */
function back(redirectUri: string, state: string, params: Record<string, string>): never {
	const target = new URL(redirectUri);
	if (state) target.searchParams.set('state', state);
	for (const [k, v] of Object.entries(params)) target.searchParams.set(k, v);
	redirect(303, target, { external: [target.origin] });
}

/**
 * Consent screen: where Meta sends the user after they pick this app as a destination in Export
 * Your Information. The user sees which kinds of data Meta wants to push here and may untick some.
 */
export const load: PageServerLoad = ({ url, setHeaders }) => {
	// A consent screen must not be framed by another site (clickjacking).
	setHeaders({ 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY' });

	const req = parseAuthorizeRequest(url.searchParams);
	if (!req.ok) error(400, req.message);
	if (req.problem)
		back(req.redirectUri, req.state, {
			error: req.problem.error,
			error_description: req.problem.description
		});

	return {
		clientLabel: req.client.label,
		retentionHours: env.archiveTtlHours,
		query: url.searchParams.toString(),
		scopes: req.scopes.flatMap((scope) => {
			const v = verticalForScope(scope);
			return v ? [{ scope, label: VERTICALS[v].label, what: VERTICALS[v].what }] : [];
		})
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const form = await request.formData();
		const query = form.get('query');
		// Re-validate everything: the form field is user-controlled.
		const req = parseAuthorizeRequest(new URLSearchParams(typeof query === 'string' ? query : ''));
		if (!req.ok) error(400, req.message);
		if (req.problem)
			back(req.redirectUri, req.state, {
				error: req.problem.error,
				error_description: req.problem.description
			});

		const chosen = form
			.getAll('scopes')
			.map(String)
			.filter((s) => req.scopes.includes(s));
		if (form.get('decision') !== 'allow' || !chosen.length)
			back(req.redirectUri, req.state, { error: 'access_denied' });

		const code = createAuthorization({
			sessionId: locals.sessionId,
			client: req.client,
			scopes: chosen,
			redirectUri: req.redirectUri,
			challenge: req.challenge
		});
		back(req.redirectUri, req.state, { code });
	}
};
