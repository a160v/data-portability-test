import { createHash, timingSafeEqual } from 'node:crypto';
import { sign } from '../crypto';
import { env } from '../env';

/**
 * Meta's portability model is PUSH: the user starts a transfer inside Meta's "Export Your
 * Information" (EYI) tool and Meta's Data Transfer Project worker calls OUR APIs. So in this
 * app Meta is the OAuth *client* and we are the OAuth *provider* and importer.
 *
 * Docs: https://developers.facebook.com/documentation/data-portability/onboarding-guide
 * Importer wire format ("Generic Importers"):
 *   https://github.com/dtinit/data-transfer-project/blob/master/extensions/data-transfer/portability-data-transfer-generic/README.md
 */

/** The four DTP "verticals" a Universal (Generic) Adapter can import. One endpoint each. */
export type Vertical = 'media' | 'blobs' | 'calendar' | 'social-posts';

export const VERTICALS: Record<Vertical, { scope: string; label: string; what: string }> = {
	media: {
		scope: 'media.write',
		label: 'Photos & videos',
		what: 'Albums, photos and videos from Facebook and Instagram'
	},
	'social-posts': {
		scope: 'social_posts.write',
		label: 'Posts',
		what: 'Posts from Facebook, Instagram and Threads'
	},
	blobs: {
		scope: 'blobs.write',
		label: 'Archive files',
		what: 'The full Export Your Information archive (files and folders)'
	},
	calendar: {
		scope: 'calendar.write',
		label: 'Events',
		what: 'Facebook events and calendars'
	}
};

export const VERTICAL_IDS = Object.keys(VERTICALS) as Vertical[];
export const ALL_SCOPES = VERTICAL_IDS.map((v) => VERTICALS[v].scope);
export const verticalForScope = (scope: string) =>
	VERTICAL_IDS.find((v) => VERTICALS[v].scope === scope);

export const SIMULATOR_CLIENT_ID = 'meta-simulator';
export const ACCESS_TOKEN_TTL_S = 3600;
/**
 * Meta stores the authorization code and only exchanges it when the user submits the transfer
 * (minutes later, after choosing data and schedule), so a 60 s code lifetime would break real
 * transfers. Single-use and bound to the client secret, so 30 min is a safe window.
 */
export const CODE_TTL_MS = 30 * 60_000;
/** Meta's longest recurring schedule is three years; refresh tokens must outlive it. */
export const GRANT_TTL_MS = (3 * 365 + 30) * 864e5;

export interface OAuthClient {
	id: string;
	secret: string;
	label: string;
	redirectUris: string[];
}

/** Meta itself (credentials from .env) and, in dev, a built-in stand-in for Meta's worker. */
export function findClient(clientId: string): OAuthClient | undefined {
	if (!clientId) return undefined;
	if (clientId === env.meta.clientId && env.meta.clientSecret) {
		return {
			id: clientId,
			secret: env.meta.clientSecret,
			label: 'Meta',
			redirectUris: env.meta.redirectUris
		};
	}
	if (clientId === SIMULATOR_CLIENT_ID && env.meta.simulator) {
		return {
			id: clientId,
			secret: simulatorSecret(),
			label: 'Meta simulator',
			redirectUris: [simulatorRedirectUri()]
		};
	}
	return undefined;
}

export const simulatorSecret = () => sign('meta-simulator-client-secret');
export const simulatorRedirectUri = () => `${env.baseUrl}/meta/simulator/callback`;

const digest = (v: string) => createHash('sha256').update(v).digest();
/** Constant-time string comparison (hashing first makes the lengths equal). */
export const safeEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
