/**
 * What "bring my content to Chirp" can take from Google, and where it lands. Shared by the
 * server (what to ask Google for) and the pages (what to tell the user).
 *
 * Google's Data Portability policy asks for the minimum: every group here is something Chirp
 * really imports, and nothing else is requested. The two ticked by default are the heart of the
 * feature (public YouTube videos and the Google Play library); the rest are optional extras the
 * user has to tick themselves.
 */
export interface ImportCategory {
	/** Google resource group id, also the suffix of its OAuth scope. */
	group: string;
	label: string;
	/** Which Google product it comes from, for grouping on the page. */
	product: 'YouTube' | 'Google Play';
	/** Where it shows up on Chirp. */
	into: string;
	brings: string;
	leavesOut?: string;
	/** Ticked when the page opens. */
	defaultOn?: boolean;
	/** Supports Google's startTime/endTime filter: the user can limit how far back to go. */
	timeFilter?: boolean;
}

export const IMPORT_CATEGORIES: ImportCategory[] = [
	{
		group: 'youtube.public_videos',
		label: 'Your public YouTube videos',
		product: 'YouTube',
		into: 'Videos',
		brings:
			'Every public video you uploaded, with all the details Google exports about it: title, description, tags, category, language, duration, dates, thumbnail link, where it was recorded, its text and stickers.',
		leavesOut:
			'The video files themselves (they stay on YouTube, Chirp keeps a link) and your private and unlisted videos.',
		defaultOn: true
	},
	{
		group: 'play.library',
		label: 'Google Play library',
		product: 'Google Play',
		into: 'Library',
		brings:
			'The apps, books, movies, music and games in your Google Play library: title, type, when you got it and a link to its store page.',
		defaultOn: true
	},
	{
		group: 'play.installs',
		label: 'Apps you installed',
		product: 'Google Play',
		into: 'Library',
		brings:
			'The apps you installed from Google Play, with the dates of first install and last update.',
		leavesOut: 'Which of your devices they are on (model, manufacturer, carrier).'
	},
	{
		group: 'play.purchases',
		label: 'Google Play purchases',
		product: 'Google Play',
		into: 'Library',
		brings: 'What you bought on Google Play: title, type, price, status and date.',
		leavesOut: 'How you paid, who in your family paid, and gift details.'
	},
	{
		group: 'play.subscriptions',
		label: 'Google Play subscriptions',
		product: 'Google Play',
		into: 'Library',
		brings: 'Your Google Play subscriptions: title, status, renewal and expiry dates and price.',
		leavesOut: 'The history of changes and cancellations.'
	},
	{
		group: 'youtube.channel',
		label: 'Channel profile',
		product: 'YouTube',
		into: 'Your profile',
		brings: 'Your channel name, description and country become your Chirp name, bio and country.',
		leavesOut: 'Banner, avatar and channel settings.'
	},
	{
		group: 'youtube.posts',
		label: 'Community posts',
		product: 'YouTube',
		into: 'Posts and Photos',
		brings: 'The text and pictures of the posts you wrote on YouTube, with their dates.',
		leavesOut: 'Poll and quiz answers, sponsor-only settings.'
	},
	{
		group: 'youtube.comments',
		label: 'Comments',
		product: 'YouTube',
		into: 'Comments',
		brings:
			'The comments you wrote on YouTube, with their dates and a link back to where you wrote them.'
	},
	{
		group: 'youtube.subscriptions',
		label: 'Subscriptions',
		product: 'YouTube',
		into: 'People → Following',
		brings: 'The channels you subscribe to, as the people you follow on Chirp.',
		leavesOut: 'Who follows you: Google does not export that.'
	},
	{
		group: 'myactivity.youtube',
		label: 'Watch and search history',
		product: 'YouTube',
		into: 'Activity',
		brings: 'The videos you watched and what you searched for on YouTube.',
		leavesOut:
			'Everything else in My Activity, and older entries beyond the 1,000 most recent of each.',
		timeFilter: true
	}
];

export const IMPORT_GROUPS = IMPORT_CATEGORIES.map((c) => c.group);

/** How far back the activity export goes. null = everything Google has. */
export const ACTIVITY_PERIODS = [
	{ id: '3m', label: 'Last 3 months', months: 3 },
	{ id: '12m', label: 'Last 12 months', months: 12 },
	{ id: 'all', label: 'Everything', months: null }
] as const;

export type ActivityPeriod = (typeof ACTIVITY_PERIODS)[number]['id'];
