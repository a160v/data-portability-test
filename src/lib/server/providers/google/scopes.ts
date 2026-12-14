import type { ResourceGroup } from '../../portability/types';

export const scopeUrl = (group: string) =>
	`https://www.googleapis.com/auth/dataportability.${group}`;

const R = 'restricted' as const;
const S = 'sensitive' as const;

/**
 * Curated subset of the ~90 DPAPI resource groups, chosen for a social-media audience.
 * Source: https://developers.google.com/data-portability/user-guide/scopes
 * Sensitivity matters: restricted scopes need a security assessment before the app can be published.
 * Time filters: only myactivity.{youtube,maps,search,myadcenter,shopping,play} and chrome.history.
 * TODO: generate the full list from the scopes page.
 */
export const GOOGLE_GROUPS: ResourceGroup[] = [
	{
		id: 'myactivity.youtube',
		label: 'YouTube watch & search activity',
		category: 'YouTube',
		sensitivity: R,
		supportsTimeFilter: true
	},
	{
		id: 'youtube.public_videos',
		label: 'Your public videos',
		category: 'YouTube',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'youtube.private_videos',
		label: 'Your private videos',
		category: 'YouTube',
		sensitivity: R,
		supportsTimeFilter: false
	},
	{
		id: 'youtube.channel',
		label: 'Channel info',
		category: 'YouTube',
		sensitivity: R,
		supportsTimeFilter: false
	},
	{
		id: 'youtube.posts',
		label: 'Community posts',
		category: 'YouTube',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'youtube.comments',
		label: 'Comments',
		category: 'YouTube',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'youtube.subscriptions',
		label: 'Channel subscriptions',
		category: 'YouTube',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'myactivity.search',
		label: 'Search activity',
		category: 'Search',
		sensitivity: R,
		supportsTimeFilter: true
	},
	{
		id: 'myactivity.myadcenter',
		label: 'Ad interactions (My Ad Center)',
		category: 'Ads',
		sensitivity: S,
		supportsTimeFilter: true
	},
	{
		id: 'myactivity.maps',
		label: 'Maps activity',
		category: 'Maps',
		sensitivity: R,
		supportsTimeFilter: true
	},
	{
		id: 'maps.starred_places',
		label: 'Starred places',
		category: 'Maps',
		sensitivity: R,
		supportsTimeFilter: false
	},
	{
		id: 'myactivity.shopping',
		label: 'Shopping activity',
		category: 'Shopping',
		sensitivity: R,
		supportsTimeFilter: true
	},
	{
		id: 'shopping.addresses',
		label: 'Shopping addresses',
		category: 'Shopping',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'myactivity.play',
		label: 'Play activity',
		category: 'Play',
		sensitivity: R,
		supportsTimeFilter: true
	},
	{
		id: 'play.library',
		label: 'Play library',
		category: 'Play',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'play.installs',
		label: 'Play app installs',
		category: 'Play',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'play.purchases',
		label: 'Play purchases',
		category: 'Play',
		sensitivity: R,
		supportsTimeFilter: false
	},
	{
		id: 'play.subscriptions',
		label: 'Play subscriptions',
		category: 'Play',
		sensitivity: S,
		supportsTimeFilter: false
	},
	{
		id: 'chrome.history',
		label: 'Chrome history',
		category: 'Chrome',
		sensitivity: R,
		supportsTimeFilter: true
	},
	{
		id: 'chrome.bookmarks',
		label: 'Chrome bookmarks',
		category: 'Chrome',
		sensitivity: R,
		supportsTimeFilter: false
	}
];
