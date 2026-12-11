import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getProvider } from '#lib/server/portability/registry.js';
import { consumeAuthState, saveGrant } from '#lib/server/portability/grants.js';
import { ProviderHttpError } from '#lib/server/http.js';

/**
 * OAuth redirect target. Verifies state, exchanges the code (PKCE), then asks the provider
 * which groups were ACTUALLY granted: users can untick scopes on the consent screen.
 */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const provider = getProvider(params.provider, locals.sessionId);
	const state = url.searchParams.get('state') ?? '';
	const { verifier, groups, range } = consumeAuthState(state, locals.sessionId, provider.id);

	const denied = url.searchParams.get('error');
	if (denied) redirect(303, `/providers/${provider.id}?denied=${encodeURIComponent(denied)}`);

	const code = url.searchParams.get('code');
	if (!code) error(400, 'Missing authorization code');

	try {
		const tokens = await provider.exchangeCode(code, verifier);
		const access = await provider.checkAccess(tokens);
		const grantId = saveGrant({
			sessionId: locals.sessionId,
			provider: provider.id,
			requested: groups,
			access,
			range,
			tokens
		});
		redirect(303, `/grants/${grantId}`);
	} catch (e) {
		if (e instanceof ProviderHttpError)
			error(502, `${provider.label} rejected the request: ${e.message}`);
		throw e;
	}
};
