import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (fallback: string) => (v: string | undefined) =>
	v === undefined || v === '' ? fallback : v;
const num = (fallback: number) => (v: string | undefined) => {
	if (v === undefined || v === '') return fallback;
	const n = Number(v);
	if (!Number.isFinite(n)) throw new Error(`expected a number, got "${v}"`);
	return n;
};

/**
 * Normalise an origin setting. `localhost:5173` (no scheme) is a common slip: it would produce
 * redirect URIs that browsers and Kit's redirect allowlist treat as garbage. Add the scheme
 * (http for loopback, https otherwise) and fail loudly at startup if it still isn't a URL.
 */
const origin = (name: string) => (v: string | undefined) => {
	if (v === undefined || v.trim() === '') return '';
	let raw = v.trim();
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
		raw = `${/^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(raw) ? 'http' : 'https'}://${raw}`;
	}
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new Error(`${name} must be an origin like http://localhost:5173, got "${v}"`);
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new Error(`${name} must use http or https, got "${v}"`);
	}
	return url.origin;
};

/** All server-side config. See .env.example. Only SESSION_SECRET matters for the mock platform. */
export const variables = defineEnvVars({
	PUBLIC_BASE_URL: {
		schema: origin('PUBLIC_BASE_URL'),
		description:
			'Origin this app is served from (redirect URIs, signed URLs). Unset: the origin the browser used (dev convenience)'
	},
	SESSION_SECRET: {
		schema: optional(''),
		description: 'Signs session cookies and encrypts tokens at rest (16+ chars)'
	},
	GOOGLE_CLIENT_ID: { schema: optional(''), description: 'Google OAuth web client id' },
	GOOGLE_CLIENT_SECRET: { schema: optional(''), description: 'Google OAuth web client secret' },
	GOOGLE_REDIRECT_URI: {
		schema: optional(''),
		description: 'Defaults to PUBLIC_BASE_URL/auth/google/callback'
	},
	GOOGLE_PROJECT_NUMBER: {
		schema: optional(''),
		description: 'GCP project number, for the consent renewal link'
	},
	// Meta pushes data to us (we are a "destination" in its Export Your Information tool), so these
	// are credentials WE issue to Meta as an OAuth client, not credentials we use against Meta.
	META_APP_ID: {
		schema: optional(''),
		description: 'Id of the Data Transfer App on developers.facebook.com (for the release request)'
	},
	META_OAUTH_CLIENT_ID: {
		schema: optional(''),
		description: 'OAuth client id Meta uses against our authorize/token endpoints'
	},
	META_OAUTH_CLIENT_SECRET: {
		schema: optional(''),
		description:
			'OAuth client secret Meta sends when exchanging a code (also entered in Meta’s form)'
	},
	META_REDIRECT_URIS: {
		schema: optional(''),
		description: 'Space/comma separated exact redirect URLs from the Meta developer portal'
	},
	META_SERVICE_ID: {
		schema: optional(''),
		description: 'Our destination id in Meta’s EYI deep links (import_service=…)'
	},
	META_SIMULATOR: {
		schema: optional(''),
		description:
			'Local stand-in for Meta’s transfer worker. 1 = on, 0 = off, empty = on in dev only'
	},
	META_QUOTA_MB: {
		schema: num(500),
		description: 'Max data stored per session from Meta transfers'
	},
	META_MAX_ITEM_MB: { schema: num(100), description: 'Max size of one received photo/video/file' },
	CONTACT_EMAIL: {
		schema: optional(''),
		description: 'Shown on the privacy and security pages (Meta reviews both)'
	},
	MOCK_JOB_SECONDS: { schema: num(15), description: 'How long a mock export takes' },
	MOCK_COOLDOWN_SECONDS: {
		schema: num(120),
		description: 'Mock time-based cooldown (Google: 24 h)'
	},
	DATA_DIR: { schema: optional('./data') },
	ARCHIVE_TTL_HOURS: { schema: num(24) },
	MAX_ARCHIVE_MB: {
		schema: num(4096),
		description:
			'Largest single export file the app will download. A Google archive of YouTube videos holds the video files and can be many GB'
	},
	DEV_INSPECTOR: { schema: optional('1') }
});
