import { env } from '../../env';
import { apiFetch, type HttpCtx } from '../../http';
import {
	MOCK_CLIENT_ID,
	MOCK_CLIENT_SECRET,
	MOCK_GROUPS,
	MOCK_PLATFORM_NAME,
	groupFromMockScope,
	mockScope
} from '../../mock-platform/config';
import type { PortabilityProvider, RemoteJobState } from '../../portability/types';
import { mapAccessType, mapState, toTokenSet, type OAuthTokenResponse } from '../common';

/**
 * Client for the in-app fake platform. Talks plain HTTP to /mock-platform/*, exactly like the
 * Google adapter talks to dataportability.googleapis.com. Diff the two files in the workshop.
 */
export function mockProvider(ctx: HttpCtx): PortabilityProvider {
	const base = () => `${env.baseUrl}/mock-platform`;
	const redirectUri = () => `${env.baseUrl}/auth/mock/callback`;
	const scopeToGroup = (scope: string) =>
		scope.startsWith('chirp.portability.') ? groupFromMockScope(scope) : undefined;

	return {
		id: 'mock',
		label: `${MOCK_PLATFORM_NAME} (mock platform)`,
		tagline:
			'A fictional social network running inside this app. It implements the same API contract as Google, so no Google account is needed.',
		legalBasis: ['GDPR Art. 20', 'DMA Art. 6(9) (as if Chirp were a gatekeeper)'],
		docsUrl: '/mock-platform',
		available: true,
		maxScopesPerRequest: 20,
		resourceGroups: MOCK_GROUPS,
		manageConsentUrl: '/mock-platform',

		authorizeUrl({ groups, state, codeChallenge }) {
			const u = new URL(`${base()}/oauth/authorize`);
			u.searchParams.set('client_id', MOCK_CLIENT_ID);
			u.searchParams.set('redirect_uri', redirectUri());
			u.searchParams.set('response_type', 'code');
			u.searchParams.set('scope', groups.map(mockScope).join(' '));
			u.searchParams.set('state', state);
			u.searchParams.set('code_challenge', codeChallenge);
			u.searchParams.set('code_challenge_method', 'S256');
			return u;
		},

		async exchangeCode(code, verifier) {
			const r = await apiFetch<OAuthTokenResponse>(ctx, `${base()}/oauth/token`, {
				form: {
					grant_type: 'authorization_code',
					code,
					code_verifier: verifier,
					redirect_uri: redirectUri(),
					client_id: MOCK_CLIENT_ID,
					client_secret: MOCK_CLIENT_SECRET
				}
			});
			return toTokenSet(r, undefined, scopeToGroup);
		},

		async refresh(tokens) {
			const r = await apiFetch<OAuthTokenResponse>(ctx, `${base()}/oauth/token`, {
				form: {
					grant_type: 'refresh_token',
					refresh_token: tokens.refreshToken ?? '',
					client_id: MOCK_CLIENT_ID,
					client_secret: MOCK_CLIENT_SECRET
				}
			});
			return toTokenSet(r, tokens, scopeToGroup);
		},

		async checkAccess(tokens) {
			const r = await apiFetch<{ oneTimeResources?: string[]; timeBasedResources?: string[] }>(
				ctx,
				`${base()}/v1/accessType:check`,
				{ token: tokens.accessToken, json: {} }
			);
			return { oneTime: r.oneTimeResources ?? [], timeBased: r.timeBasedResources ?? [] };
		},

		async initiate(tokens, group, range) {
			const r = await apiFetch<{ archiveJobId: string; accessType?: string }>(
				ctx,
				`${base()}/v1/portabilityArchive:initiate`,
				{
					token: tokens.accessToken,
					json: { resources: [group], startTime: range?.start, endTime: range?.end }
				}
			);
			return { jobId: r.archiveJobId, accessType: mapAccessType(r.accessType) };
		},

		async getState(tokens, jobId): Promise<RemoteJobState> {
			const r = await apiFetch<{
				state: string;
				urls?: string[];
				exportTime?: string;
				startTime?: string;
			}>(ctx, `${base()}/v1/archiveJobs/${encodeURIComponent(jobId)}/portabilityArchiveState`, {
				token: tokens.accessToken
			});
			return {
				state: mapState(r.state),
				urls: r.urls ?? [],
				exportTime: r.exportTime,
				startTime: r.startTime
			};
		},

		async retry(tokens, jobId) {
			const r = await apiFetch<{ archiveJobId: string }>(
				ctx,
				`${base()}/v1/archiveJobs/${encodeURIComponent(jobId)}:retry`,
				{ token: tokens.accessToken, json: {} }
			);
			return { jobId: r.archiveJobId };
		},

		async cancel(tokens, jobId) {
			await apiFetch(ctx, `${base()}/v1/archiveJobs/${encodeURIComponent(jobId)}:cancel`, {
				token: tokens.accessToken,
				json: {}
			});
		},

		async reset(tokens) {
			await apiFetch(ctx, `${base()}/v1/authorization:reset`, {
				token: tokens.accessToken,
				json: {}
			});
		},

		// Mock jobs finish in seconds, so poll often.
		pollDelayMs: (polls) => Math.min(3_000 * 2 ** Math.min(polls, 3), 20_000)
	};
}
