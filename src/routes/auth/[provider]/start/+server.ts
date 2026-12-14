import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getProvider } from '#lib/server/portability/registry.js';
import { coveredGroups, createAuthState, type AuthFlow } from '#lib/server/portability/grants.js';
import { getImport } from '#lib/server/chirp/imports.js';
import { logConsentRequest } from '#lib/server/http.js';
import type { TimeRange } from '#lib/server/portability/types.js';

/**
 * GET /auth/:provider/start?groups=a&groups=b&start=YYYY-MM-DD&end=YYYY-MM-DD → provider consent screen.
 *
 * Two extras, both to avoid sending the user to a consent screen that will answer with an error
 * page we cannot catch afterwards (Google: "Error 400: invalid_request"):
 *  - groups this session already holds a grant for are not asked for again (Google refuses
 *    repeated Data Portability scopes). `force=1` skips that check, for when the local record is
 *    stale, e.g. the user removed the app at Google by hand.
 *  - the request is checked against the provider's published rules first (provider.preflight).
 * `import=<id>` makes the callback continue into that Chirp import instead of the grant page.
 */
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
	const asked = url.searchParams.getAll('groups').filter((g) => known.has(g));
	if (!asked.length) error(400, 'Pick at least one resource group');

	let groups = asked;
	if (provider.incrementalAuthNote && url.searchParams.get('force') !== '1') {
		const covered = coveredGroups(locals.sessionId, provider.id);
		groups = asked.filter((g) => !covered.has(g));
		if (!groups.length)
			redirect(303, `/providers/${provider.id}?covered=${asked.map(encodeURIComponent).join(',')}`);
	}
	// Google returns 400 if the auth URL carries too many scopes: batch via incremental auth.
	if (groups.length > provider.maxScopesPerRequest) {
		error(
			400,
			`Too many scopes in one request (max ${provider.maxScopesPerRequest}). Ask in batches. Remaining groups can be requested from the grant page.`
		);
	}

	const problems = (provider.preflight?.(groups) ?? []).filter((i) => i.level === 'error');
	if (problems.length)
		error(
			400,
			`${provider.label} would reject this request: ${problems.map((p) => p.message).join(' ')}`
		);

	const start = url.searchParams.get('start');
	const end = url.searchParams.get('end');
	const range: TimeRange | null =
		start || end
			? {
					start: start ? new Date(start).toISOString() : undefined,
					end: end ? new Date(`${end}T23:59:59Z`).toISOString() : undefined
				}
			: null;

	// Only an import this session owns can be continued after consent.
	let flow: AuthFlow | null = null;
	const importId = url.searchParams.get('import');
	if (importId) {
		getImport(importId, locals.sessionId); // 404 unless it is ours
		flow = { kind: 'import', importId };
	}

	const { state, challenge } = createAuthState(locals.sessionId, provider.id, groups, range, flow);
	const authorizeUrl = provider.authorizeUrl({ groups, state, codeChallenge: challenge });
	logConsentRequest({ sessionId: locals.sessionId, provider: provider.id }, authorizeUrl);
	// Kit 3 blocks cross-origin redirects by default: allowlist exactly the provider's consent origin.
	redirect(303, authorizeUrl, { external: [authorizeUrl.origin] });
};
