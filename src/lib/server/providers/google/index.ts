import { env } from '../../env';
import { apiFetch, type HttpCtx } from '../../http';
import type { PortabilityProvider, RemoteJobState } from '../../portability/types';
import { mapAccessType, mapState, toTokenSet, type OAuthTokenResponse } from '../common';
import { GOOGLE_GROUPS, scopeUrl } from './scopes';

const API = 'https://dataportability.googleapis.com/v1';
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';

/**
 * Google Data Portability API (Alphabet's DMA Art. 6(9) implementation).
 * Docs: https://developers.google.com/data-portability/user-guide/overview
 *
 * Phase 3 of the plan. Raw fetch on purpose (no googleapis SDK): the workshop shows the wire.
 */
export function googleProvider(ctx: HttpCtx): PortabilityProvider {
	const configured = env.google.configured;
	const project = env.google.projectNumber;

	return {
		id: 'google',
		label: 'Google',
		tagline:
			'Data Portability API: one-time or 30/180-day continuous exports of YouTube, Search, Maps, Chrome and more.',
		legalBasis: ['DMA Art. 6(9)', 'GDPR Art. 20'],
		docsUrl: 'https://developers.google.com/data-portability/user-guide/overview',
		available: configured,
		unavailableReason: configured
			? undefined
			: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env (see docs/PLAN.md, phase 3).',
		// Too many scopes in one auth URL → HTTP 400; batch with incremental auth.
		maxScopesPerRequest: 10,
		resourceGroups: GOOGLE_GROUPS,
		renewalUrl: project
			? `https://myaccount.google.com/connections/link?project_number=${project}`
			: undefined,
		manageConsentUrl: 'https://myaccount.google.com/connections',
		incrementalAuthNote:
			'If Google shows "Error 400: invalid_request", this Google account most likely still has an active authorization for this app that already includes one of the groups you picked. Google will not add the same Data Portability scopes again. Remove the app at Google (Manage at provider), or use "Reset authorization" on the Grants page, then try again.',

		authorizeUrl({ groups, state, codeChallenge }) {
			const u = new URL(AUTH);
			u.searchParams.set('client_id', env.google.clientId);
			u.searchParams.set('redirect_uri', env.google.redirectUri);
			u.searchParams.set('response_type', 'code');
			// DPAPI scopes ONLY: mixing in e.g. userinfo.email makes the request fail.
			u.searchParams.set('scope', groups.map(scopeUrl).join(' '));
			// Needed for time-based access (exports can outlive a 1 h access token).
			u.searchParams.set('access_type', 'offline');
			// Always show the account chooser: DPAPI only works for personal, adult accounts, and
			// browsers are often signed in to a work or school account that Google would pick silently.
			u.searchParams.set('prompt', 'select_account consent');
			u.searchParams.set('state', state);
			u.searchParams.set('code_challenge', codeChallenge);
			u.searchParams.set('code_challenge_method', 'S256');
			// NEVER set include_granted_scopes=true with DPAPI scopes.
			return u;
		},

		async exchangeCode(code, verifier) {
			const r = await apiFetch<OAuthTokenResponse>(ctx, TOKEN, {
				form: {
					grant_type: 'authorization_code',
					code,
					code_verifier: verifier,
					redirect_uri: env.google.redirectUri,
					client_id: env.google.clientId,
					client_secret: env.google.clientSecret
				}
			});
			return toTokenSet(r);
		},

		async refresh(tokens) {
			const r = await apiFetch<OAuthTokenResponse>(ctx, TOKEN, {
				form: {
					grant_type: 'refresh_token',
					refresh_token: tokens.refreshToken ?? '',
					client_id: env.google.clientId,
					client_secret: env.google.clientSecret
				}
			});
			return toTokenSet(r, tokens);
		},

		async checkAccess(tokens) {
			// TODO(phase 3): confirm response field names against a live call.
			const r = await apiFetch<{ oneTimeResources?: string[]; timeBasedResources?: string[] }>(
				ctx,
				`${API}/accessType:check`,
				{ token: tokens.accessToken, json: {} }
			);
			return { oneTime: r.oneTimeResources ?? [], timeBased: r.timeBasedResources ?? [] };
		},

		async initiate(tokens, group, range) {
			const r = await apiFetch<{ archiveJobId: string; accessType?: string }>(
				ctx,
				`${API}/portabilityArchive:initiate`,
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
			}>(ctx, `${API}/archiveJobs/${encodeURIComponent(jobId)}/portabilityArchiveState`, {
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
				`${API}/archiveJobs/${encodeURIComponent(jobId)}:retry`,
				{ token: tokens.accessToken, json: {} }
			);
			return { jobId: r.archiveJobId };
		},

		async cancel(tokens, jobId) {
			await apiFetch(ctx, `${API}/archiveJobs/${encodeURIComponent(jobId)}:cancel`, {
				token: tokens.accessToken,
				json: {}
			});
		},

		async reset(tokens) {
			await apiFetch(ctx, `${API}/authorization:reset`, { token: tokens.accessToken, json: {} });
		},

		// Google: poll every 5–60 minutes.
		pollDelayMs: (polls) => Math.min(5 * 60_000 * 2 ** polls, 60 * 60_000)
	};
}
