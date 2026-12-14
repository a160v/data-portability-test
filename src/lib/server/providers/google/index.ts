import { env } from '../../env';
import { apiFetch, type HttpCtx } from '../../http';
import type { ConsentIssue, PortabilityProvider, RemoteJobState } from '../../portability/types';
import { mapAccessType, mapState, toTokenSet, type OAuthTokenResponse } from '../common';
import { consentRequestIssues, groupFromScope } from './preflight';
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
			'Google remembers what this app was granted. If the account still holds an authorization for one of the groups you pick (an export started in the last 14 days, a 30/180-day grant, or a consent this app never finished saving), Google refuses the request with "Error 400: invalid_request", "Incremental auth is not allowed". This app skips groups it knows are granted. If Google still shows the error, remove the app at Google (Manage at provider) or use "Reset authorization" on the Grants page, then try again.',
		get redirectUri() {
			return env.google.redirectUri;
		},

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
			// NEVER set include_granted_scopes=true with DPAPI scopes. Sent as an explicit false (the
			// value Google's own examples use) so no client default or proxy can turn it on.
			u.searchParams.set('include_granted_scopes', 'false');
			return u;
		},

		preflight(groups) {
			const issues: ConsentIssue[] = [];
			const id = env.google.clientId;
			if (id && !/\.apps\.googleusercontent\.com$/.test(id))
				issues.push({
					level: 'warn',
					message:
						'GOOGLE_CLIENT_ID does not end in .apps.googleusercontent.com. Copy the client id of an OAuth client of type "Web application" from Google Cloud Console.'
				});
			// Placeholders for state and challenge: only the shape of the request is checked.
			const probe = this.authorizeUrl({ groups, state: 'x', codeChallenge: 'x' });
			issues.push(...consentRequestIssues(probe));
			return issues;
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
			return toTokenSet(r, undefined, groupFromScope);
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
			return toTokenSet(r, tokens, groupFromScope);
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
