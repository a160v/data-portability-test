import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getProvider } from '#lib/server/portability/registry.js';
import { createAuthState } from '#lib/server/portability/grants.js';
import type { TimeRange } from '#lib/server/portability/types.js';

/** GET /auth/:provider/start?groups=a&groups=b&start=YYYY-MM-DD&end=YYYY-MM-DD → provider consent screen. */
export const GET: RequestHandler = ({ params, url, locals }) => {
	const provider = getProvider(params.provider, locals.sessionId);
	if (!provider.available)
		error(400, provider.unavailableReason ?? `${provider.label} is not available`);
	if (provider.mode === 'receive')
		error(
			400,
			`${provider.label} pushes data to this app: there is no consent flow to start here.`
		);

	const known = new Set(provider.resourceGroups.map((g) => g.id));
	const groups = url.searchParams.getAll('groups').filter((g) => known.has(g));
	if (!groups.length) error(400, 'Pick at least one resource group');
	// Google returns 400 if the auth URL carries too many scopes: batch via incremental auth.
	if (groups.length > provider.maxScopesPerRequest) {
		error(
			400,
			`Too many scopes in one request (max ${provider.maxScopesPerRequest}). Ask in batches. Remaining groups can be requested from the grant page.`
		);
	}

	const start = url.searchParams.get('start');
	const end = url.searchParams.get('end');
	const range: TimeRange | null =
		start || end
			? {
					start: start ? new Date(start).toISOString() : undefined,
					end: end ? new Date(`${end}T23:59:59Z`).toISOString() : undefined
				}
			: null;

	const { state, challenge } = createAuthState(locals.sessionId, provider.id, groups, range);
	const authorizeUrl = provider.authorizeUrl({ groups, state, codeChallenge: challenge });
	// Kit 3 blocks cross-origin redirects by default: allowlist exactly the provider's consent origin.
	redirect(303, authorizeUrl, { external: [authorizeUrl.origin] });
};
