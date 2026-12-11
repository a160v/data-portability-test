import type { JobState, TokenSet } from '../portability/types';

/** Map Google/Chirp job states to ours. */
export function mapState(s: string): JobState {
	switch (s) {
		case 'COMPLETE':
			return 'complete';
		case 'FAILED':
			return 'failed';
		case 'CANCELLED':
			return 'cancelled';
		default:
			return 'in_progress';
	}
}

export interface OAuthTokenResponse {
	access_token: string;
	expires_in: number;
	refresh_token?: string;
	refresh_token_expires_in?: number;
	scope?: string;
}

export function toTokenSet(r: OAuthTokenResponse, previous?: TokenSet): TokenSet {
	const now = Date.now();
	return {
		accessToken: r.access_token,
		expiresAt: now + r.expires_in * 1000,
		// A refresh response usually omits the refresh token: keep the old one.
		refreshToken: r.refresh_token ?? previous?.refreshToken,
		refreshExpiresAt: r.refresh_token_expires_in
			? now + r.refresh_token_expires_in * 1000
			: previous?.refreshExpiresAt
	};
}

export function mapAccessType(t: string | undefined) {
	if (t === 'ACCESS_TYPE_TIME_BASED') return 'time-based' as const;
	if (t === 'ACCESS_TYPE_ONE_TIME') return 'one-time' as const;
	return undefined;
}
