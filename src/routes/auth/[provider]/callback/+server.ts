import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getProvider } from '#lib/server/portability/registry.js';
import { consumeAuthState, saveGrant } from '#lib/server/portability/grants.js';
import { ProviderHttpError } from '#lib/server/http.js';
import { cancelImport, startExportsForImport } from '#lib/server/chirp/imports.js';
import type { GrantedAccess, TokenSet } from '#lib/server/portability/types.js';

const short = (s: string) => (s.length > 300 ? `${s.slice(0, 300)}…` : s);

/** "400 invalid_grant: Bad Request": what the provider's token endpoint said. */
function describe(e: ProviderHttpError) {
	const code = (e.body as { error?: unknown } | null)?.error;
	return short(`${e.status}${typeof code === 'string' ? ` ${code}` : ''}: ${e.message}`);
}

/**
 * When accessType:check is unavailable, fall back to what the token response itself says. A
 * refresh token means time-based access, none means one-time (same rule the mock platform
 * follows). Never leave the grant unrecorded: see the callback below.
 */
function accessFromToken(tokens: TokenSet, requested: string[]): GrantedAccess {
	const groups = tokens.scopes ?? requested;
	return tokens.refreshToken
		? { oneTime: [], timeBased: groups }
		: { oneTime: groups, timeBased: [] };
}

/**
 * OAuth redirect target. Verifies state, exchanges the code (PKCE), then asks the provider
 * which groups were ACTUALLY granted: users can untick scopes on the consent screen.
 *
 * Ordering matters. By the time we get here the provider has already recorded the consent. If
 * we then fail before saving a grant, the provider remembers a grant that this app has no token
 * for, so it can neither export with it nor `authorization:reset` it, and Google answers the
 * next consent attempt with "Error 400: invalid_request / Incremental auth is not allowed".
 * Therefore: the grant is saved as soon as we hold a token, and the optional accessType:check
 * can only refine it, never block it.
 */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const provider = getProvider(params.provider, locals.sessionId);
	const state = url.searchParams.get('state') ?? '';
	const { verifier, groups, range, flow } = consumeAuthState(state, locals.sessionId, provider.id);
	const importId = flow?.kind === 'import' ? flow.importId : null;
	const back = (query: string) =>
		importId ? `/mock-platform/import?${query}` : `/providers/${provider.id}?${query}`;

	const denied = url.searchParams.get('error');
	if (denied) {
		if (importId) cancelImport(importId, locals.sessionId);
		redirect(303, back(`denied=${encodeURIComponent(denied)}`));
	}

	const code = url.searchParams.get('code');
	if (!code) error(400, 'Missing authorization code');

	let tokens: TokenSet;
	try {
		tokens = await provider.exchangeCode(code, verifier);
	} catch (e) {
		if (!(e instanceof ProviderHttpError)) throw e;
		if (importId) cancelImport(importId, locals.sessionId);
		redirect(303, back(`problem=exchange&detail=${encodeURIComponent(describe(e))}`));
	}

	let access: GrantedAccess;
	try {
		access = await provider.checkAccess(tokens);
	} catch (e) {
		if (!(e instanceof ProviderHttpError)) throw e;
		access = accessFromToken(tokens, groups); // the failed call is in the HTTP inspector
	}

	const grantId = saveGrant({
		sessionId: locals.sessionId,
		provider: provider.id,
		requested: groups,
		access,
		range,
		tokens
	});

	if (importId) {
		await startExportsForImport(locals.sessionId, importId, grantId);
		redirect(303, `/mock-platform/import/${importId}`);
	}
	redirect(303, `/grants/${grantId}`);
};
