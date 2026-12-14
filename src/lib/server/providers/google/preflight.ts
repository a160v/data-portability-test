import type { ConsentIssue } from '../../portability/types';

/**
 * Checks for the ways a Data Portability consent request is known to fail with Google's
 * "Error 400: invalid_request" (shown on Google's own page, so we cannot catch it afterwards).
 * Sources:
 *   https://developers.google.com/data-portability/user-guide/configure-oauth  (scope restrictions)
 *   https://developers.google.com/data-portability/user-guide/troubleshooting
 *   https://developers.google.com/identity/protocols/oauth2/web-server#uri-validation
 *
 * Pure on purpose (no SvelteKit imports): it is unit-testable and cheap to run on every request.
 */

export const SCOPE_PREFIX = 'https://www.googleapis.com/auth/dataportability.';

/** Scope string → resource group id, or undefined if it is not a Data Portability scope. */
export const groupFromScope = (scope: string): string | undefined =>
	scope.startsWith(SCOPE_PREFIX) ? scope.slice(SCOPE_PREFIX.length) : undefined;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const isLoopback = (host: string) => LOOPBACK.has(host) || host.endsWith('.localhost');
const isRawIp = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[');

/** Suffixes that are not in the public suffix list, so Google refuses them as redirect hosts. */
const PRIVATE_SUFFIXES = [
	'local',
	'lan',
	'home',
	'internal',
	'intranet',
	'corp',
	'test',
	'example',
	'invalid'
];

/**
 * Google's redirect URI validation rules (web clients). Breaking one of them is reported as
 * "Error 400: invalid_request" (not redirect_uri_mismatch, which is for an unregistered URI).
 */
export function redirectUriIssues(raw: string): ConsentIssue[] {
	const out: ConsentIssue[] = [];
	const err = (message: string) => out.push({ level: 'error', message });
	let u: URL;
	try {
		u = new URL(raw);
	} catch {
		err(`The redirect URI "${raw}" is not a valid absolute URL.`);
		return out;
	}
	const host = u.hostname.toLowerCase();
	const loopback = isLoopback(host);

	if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback))
		err(
			`Google only accepts https redirect URIs (plain http is allowed for localhost only). This one is ${u.protocol}//${u.host}. Serve the app over https, or set PUBLIC_BASE_URL / GOOGLE_REDIRECT_URI to an https address.`
		);
	if (isRawIp(host) && !loopback)
		err(
			`Google refuses redirect URIs that use a raw IP address (${host}). Use a hostname, or open the app on localhost.`
		);
	if (u.username || u.password) err('A redirect URI cannot contain a username or password.');
	if (u.hash) err('A redirect URI cannot contain a #fragment.');
	if (/[*]/.test(raw)) err('A redirect URI cannot contain wildcards.');
	// Checked on the raw string: URL() resolves ".." segments away before we could see them.
	if (/(^|[/\\])\.\.([/\\?#]|$)|%2e%2e/i.test(raw))
		err('A redirect URI cannot contain path traversal (".." segments).');
	if (host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com'))
		err('A redirect URI cannot be on googleusercontent.com.');

	if (!loopback && !isRawIp(host)) {
		const labels = host.split('.');
		if (labels.length < 2)
			out.push({
				level: 'warn',
				message: `"${host}" has no top-level domain. Google only accepts hosts whose TLD is on the public suffix list.`
			});
		else if (PRIVATE_SUFFIXES.includes(labels.at(-1)!))
			out.push({
				level: 'warn',
				message: `".${labels.at(-1)}" is not a public top-level domain, so Google will most likely reject ${host} as a redirect host.`
			});
	}
	return out;
}

/** Longest authorization URL we are willing to send. Google fails on very long scope lists. */
const MAX_URL_LENGTH = 4000;

/** The consent request itself: scopes, parameters and length. */
export function consentRequestIssues(url: URL): ConsentIssue[] {
	const out: ConsentIssue[] = [];
	const err = (message: string) => out.push({ level: 'error', message });

	const scopes = (url.searchParams.get('scope') ?? '').split(/\s+/).filter(Boolean);
	if (!scopes.length) err('The request carries no scopes.');
	const foreign = scopes.filter((s) => !groupFromScope(s));
	if (foreign.length)
		err(
			`Data Portability scopes cannot be mixed with other scopes (${foreign.join(', ')}). Google answers a mixed request with Error 400: invalid_request.`
		);
	if (url.searchParams.get('include_granted_scopes') === 'true')
		err(
			'include_granted_scopes=true is never allowed with Data Portability scopes: Google answers it with "Incremental auth is not allowed" (Error 400: invalid_request).'
		);
	if (url.href.length > MAX_URL_LENGTH)
		err(
			`The consent URL is ${url.href.length} characters long. Google answers requests with too many scopes with a 400 (URL length): ask in smaller batches.`
		);

	out.push(...redirectUriIssues(url.searchParams.get('redirect_uri') ?? ''));
	return out;
}
