import type { ResourceGroup } from '../portability/types';

/**
 * "Chirp" is a fictional social platform that implements the SAME contract as Google's
 * Data Portability API. In the workshop it plays "your platform": everything under
 * src/routes/mock-platform is what an attending platform would have to build.
 */
export const MOCK_PLATFORM_NAME = 'Chirp';
export const MOCK_CLIENT_ID = 'workshop-app';
export const MOCK_CLIENT_SECRET = 'workshop-secret';
export const MOCK_ACCESS_TOKEN_TTL_S = 3600;

export const MOCK_GROUPS: ResourceGroup[] = [
	{
		id: 'profile',
		label: 'Profile & account info',
		category: 'Account',
		sensitivity: 'sensitive',
		supportsTimeFilter: false
	},
	{
		id: 'connections',
		label: 'Followers & following',
		category: 'Account',
		sensitivity: 'sensitive',
		supportsTimeFilter: false
	},
	{
		id: 'posts',
		label: 'Your posts (incl. media)',
		category: 'Content',
		sensitivity: 'sensitive',
		supportsTimeFilter: false
	},
	{
		id: 'comments',
		label: 'Your comments',
		category: 'Content',
		sensitivity: 'sensitive',
		supportsTimeFilter: false
	},
	{
		id: 'messages',
		label: 'Direct messages',
		category: 'Content',
		sensitivity: 'restricted',
		supportsTimeFilter: false
	},
	{
		id: 'activity.watch',
		label: 'Watch history',
		category: 'Activity',
		sensitivity: 'restricted',
		supportsTimeFilter: true
	},
	{
		id: 'activity.search',
		label: 'Search history',
		category: 'Activity',
		sensitivity: 'restricted',
		supportsTimeFilter: true
	},
	{
		id: 'activity.ads',
		label: 'Ad interactions',
		category: 'Activity',
		sensitivity: 'sensitive',
		supportsTimeFilter: true
	},
	{
		id: 'diagnostics.flaky',
		label: 'Flaky export (fails once, to demo retry)',
		category: 'Workshop',
		sensitivity: 'sensitive',
		supportsTimeFilter: false
	}
];

/** Scope string as it appears in the OAuth URL, mirroring Google's `.../auth/dataportability.<group>` format. */
export const mockScope = (group: string) => `chirp.portability.${group}`;
export const groupFromMockScope = (scope: string) => scope.replace(/^chirp\.portability\./, '');
