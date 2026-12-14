import { dev } from '$app/env';
import * as raw from '$app/env/private';

const g = globalThis as unknown as { __dpOrigin?: string };

/**
 * When PUBLIC_BASE_URL is unset, remember the origin the app was reached on (e.g. Vite picked
 * :5174 because :5173 was busy) so redirect URIs and signed URLs point back at this server.
 * The background poller has no request, so it uses the last origin seen.
 */
export function observeOrigin(origin: string) {
	if (!raw.PUBLIC_BASE_URL) g.__dpOrigin = origin;
}

/** Typed access to server env vars (declared and defaulted in src/env.ts). */
export const env = {
	get baseUrl() {
		return (raw.PUBLIC_BASE_URL || g.__dpOrigin || 'http://localhost:5173').replace(/\/$/, '');
	},
	get sessionSecret() {
		const s = raw.SESSION_SECRET;
		if (!s || s.length < 16) {
			if (!dev) throw new Error('SESSION_SECRET must be set (16+ chars)');
			return 'dev-only-insecure-session-secret';
		}
		return s;
	},
	google: {
		get clientId() {
			return raw.GOOGLE_CLIENT_ID ?? '';
		},
		get clientSecret() {
			return raw.GOOGLE_CLIENT_SECRET ?? '';
		},
		get redirectUri() {
			return raw.GOOGLE_REDIRECT_URI || `${env.baseUrl}/auth/google/callback`;
		},
		get projectNumber() {
			return raw.GOOGLE_PROJECT_NUMBER ?? '';
		},
		get configured() {
			return Boolean(raw.GOOGLE_CLIENT_ID && raw.GOOGLE_CLIENT_SECRET);
		}
	},
	/** Meta is push-based: we are the OAuth provider + importer API, and Meta is the client. */
	meta: {
		get appId() {
			return raw.META_APP_ID ?? '';
		},
		get clientId() {
			return raw.META_OAUTH_CLIENT_ID ?? '';
		},
		get clientSecret() {
			return raw.META_OAUTH_CLIENT_SECRET ?? '';
		},
		get redirectUris(): string[] {
			return (raw.META_REDIRECT_URIS ?? '').split(/[\s,]+/).filter(Boolean);
		},
		get serviceId() {
			return raw.META_SERVICE_ID ?? '';
		},
		/** Never on by default in production: it mints tokens for a built-in OAuth client. */
		get simulator() {
			const v = raw.META_SIMULATOR;
			return v === '1' || (v !== '0' && dev);
		},
		get quotaBytes() {
			return raw.META_QUOTA_MB * 1024 * 1024;
		},
		get maxItemBytes() {
			return raw.META_MAX_ITEM_MB * 1024 * 1024;
		},
		get contactEmail() {
			return raw.CONTACT_EMAIL ?? '';
		},
		get configured() {
			return Boolean(raw.META_OAUTH_CLIENT_ID && raw.META_OAUTH_CLIENT_SECRET);
		}
	},
	mock: {
		get jobSeconds() {
			return raw.MOCK_JOB_SECONDS;
		},
		get cooldownSeconds() {
			return raw.MOCK_COOLDOWN_SECONDS;
		}
	},
	get dataDir() {
		return raw.DATA_DIR || './data';
	},
	get archiveTtlHours() {
		return raw.ARCHIVE_TTL_HOURS;
	},
	get maxArchiveBytes() {
		return raw.MAX_ARCHIVE_MB * 1024 * 1024;
	},
	get inspector() {
		return raw.DEV_INSPECTOR !== '0';
	}
};
