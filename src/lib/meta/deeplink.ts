/**
 * Deep links into Meta's "Export Your Information" (EYI) tool, preselecting this app as the
 * destination. Shared by the server and the browser (live preview), so no server imports here.
 * Reference: https://developers.facebook.com/documentation/data-portability/deep-link-guide
 *            https://developers.facebook.com/documentation/data-portability/deep-link-params
 */
export type MetaPlatform = 'facebook' | 'instagram';

export const EYI_BASE: Record<MetaPlatform, string> = {
	facebook: 'https://accountscenter.facebook.com/info_and_permissions/dyi',
	instagram: 'https://accountscenter.instagram.com/info_and_permissions/dyi'
};

const ACCOUNT_TYPE: Record<MetaPlatform, number> = { facebook: 0, instagram: 1 };

export const FORMATS = ['JSON', 'HTML'] as const;
export const DATE_RANGES = [
	['ALL_TIME', 'All time'],
	['LAST_WEEK', 'Last week'],
	['LAST_MONTH', 'Last month'],
	['LAST_3_MONTHS', 'Last 3 months'],
	['LAST_6_MONTHS', 'Last 6 months'],
	['LAST_YEAR', 'Last year'],
	['LAST_3_YEARS', 'Last 3 years'],
	['CUSTOM', 'Custom range']
] as const;
export const SCHEDULES = [
	['ONE_TIME', 'Once'],
	['ONCE_A_DAY_FOR_ONE_YEAR', 'Daily for 1 year'],
	['ONCE_A_WEEK_FOR_ONE_YEAR', 'Weekly for 1 year'],
	['ONCE_A_WEEK_FOR_THREE_YEARS', 'Weekly for 3 years'],
	['ONCE_A_MONTH_FOR_ONE_YEAR', 'Monthly for 1 year'],
	['ONCE_A_MONTH_FOR_THREE_YEARS', 'Monthly for 3 years']
] as const;

/**
 * A starter set of `sections[n]` enum values. The labels are ours; the values are the ones Meta's
 * deep-link-params page lists. That page has the full table (platform, category, label, value).
 * Meta ignores values that don't match the chosen account_type.
 */
export const SECTIONS: Record<MetaPlatform, { value: string; label: string }[]> = {
	facebook: [
		{ value: 'POSTS_YOUR_ACTIVITY', label: 'Posts' },
		{ value: 'YOUR_ACTIVITY', label: 'Your activity' },
		{ value: 'MESSENGER_V2', label: 'Messages' },
		{ value: 'FRIENDS_V2', label: 'Friends' },
		{ value: 'FOLLOWERS', label: 'Followers' },
		{ value: 'PERSONAL_INFO', label: 'Personal information' },
		{ value: 'PROFILE_PERSONAL_INFO', label: 'Profile information' },
		{ value: 'EVENTS_YOUR_ACTIVITY', label: 'Events' },
		{ value: 'GROUPS_YOUR_ACTIVITY', label: 'Groups' },
		{ value: 'MEMORIES', label: 'Memories' },
		{ value: 'FB_ARTICLES', label: 'Articles' },
		{ value: 'LOGGED_INFO', label: 'Logged information' }
	],
	instagram: [
		{ value: 'IG_YOUR_ACTIVITY', label: 'Your activity' },
		{ value: 'IG_MESSAGES', label: 'Messages' },
		{ value: 'IG_COMMENTS', label: 'Comments' },
		{ value: 'IG_SAVED', label: 'Saved' },
		{ value: 'IG_CONTACTS', label: 'Contacts' },
		{ value: 'IG_LIVE', label: 'Live' },
		{ value: 'IG_GUIDES', label: 'Guides' },
		{ value: 'IG_TOPICS', label: 'Topics' }
	]
};

export interface DeepLinkOptions {
	platform: MetaPlatform;
	/** Our destination's id as registered with Meta (META_SERVICE_ID). */
	serviceId: string;
	sections: string[];
	format: (typeof FORMATS)[number];
	dateRange: string;
	/** yyyy-mm-dd, only for CUSTOM */
	start?: string;
	end?: string;
	schedule: string;
	/** Where Meta sends the user after they submit the transfer. */
	redirectUri?: string;
}

const epoch = (day: string | undefined, endOfDay: boolean) => {
	if (!day) return null;
	const t = Date.parse(`${day}T${endOfDay ? '23:59:59' : '00:00:00'}Z`);
	return Number.isFinite(t) ? Math.floor(t / 1000) : null;
};

export function buildDeepLink(o: DeepLinkOptions): string {
	const q: [string, string | number][] = [
		['source', 'external'],
		['account_type', ACCOUNT_TYPE[o.platform]],
		['import_service', o.serviceId || 'YourServiceId']
	];
	// Keep the literal brackets Meta's own examples use (sections[0]=…).
	const valid = new Set(SECTIONS[o.platform].map((s) => s.value));
	o.sections.filter((s) => valid.has(s)).forEach((s, i) => q.push([`sections[${i}]`, s]));
	q.push(['format', o.format]);
	if (o.dateRange && o.dateRange !== 'ALL_TIME') {
		q.push(['date_range', o.dateRange]);
		if (o.dateRange === 'CUSTOM') {
			const s = epoch(o.start, false);
			const e = epoch(o.end, true);
			if (s !== null) q.push(['start', s]);
			if (e !== null) q.push(['end', e]);
		}
	}
	if (o.schedule && o.schedule !== 'ONE_TIME') q.push(['schedule_frequency', o.schedule]);
	if (o.redirectUri) q.push(['redirect_uri', o.redirectUri]);
	return `${EYI_BASE[o.platform]}?${q.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')}`;
}
