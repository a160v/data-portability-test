/**
 * The provider contract. Everything outside $lib/server/providers talks only to this.
 * Workshop slide: "if your platform exposed these operations, any third party could build this app."
 */
export type ProviderId = 'google' | 'meta' | 'mock';
export type AccessType = 'one-time' | 'time-based';
export type JobState = 'in_progress' | 'complete' | 'failed' | 'cancelled';

export interface ResourceGroup {
	/** Provider's id, e.g. 'myactivity.youtube'. */
	id: string;
	label: string;
	/** Product / category for grouping in the picker, e.g. 'YouTube'. */
	category: string;
	sensitivity: 'sensitive' | 'restricted';
	/** Whether startTime/endTime filters are accepted for this group. */
	supportsTimeFilter: boolean;
}

export interface TokenSet {
	accessToken: string;
	refreshToken?: string;
	/** epoch ms */
	expiresAt: number;
	/** epoch ms; when the refresh token (i.e. the time-based grant) stops working */
	refreshExpiresAt?: number;
	/**
	 * Resource groups the token response says were granted (its `scope` field). A second source
	 * of truth next to accessType:check, so a grant can still be recorded if that call fails.
	 */
	scopes?: string[];
}

export interface TimeRange {
	start?: string; // RFC 3339
	end?: string; // RFC 3339
}

export interface GrantedAccess {
	oneTime: string[];
	timeBased: string[];
}

export interface RemoteJobState {
	state: JobState;
	urls: string[];
	exportTime?: string;
	startTime?: string;
}

/** A problem found before sending the user to the provider's consent screen. */
export interface ConsentIssue {
	level: 'error' | 'warn';
	message: string;
}

export interface ProviderInfo {
	id: ProviderId;
	label: string;
	tagline: string;
	legalBasis: string[];
	docsUrl: string;
	/**
	 * 'pull' (default): we ask the platform for an export (Google, Chirp).
	 * 'receive': the platform pushes data to a destination we run (Meta). No initiate/poll; see
	 * $lib/server/meta and docs/META.md.
	 */
	mode?: 'pull' | 'receive';
	/** false → show as "coming soon" / needs config */
	available: boolean;
	unavailableReason?: string;
	/** Max scopes per authorization request before we must batch (incremental auth). */
	maxScopesPerRequest: number;
	resourceGroups: ResourceGroup[];
	/** e.g. Google's myaccount.google.com/connections link. */
	renewalUrl?: string;
	manageConsentUrl?: string;
	/**
	 * Set when the provider refuses a consent request that includes scopes the user already
	 * granted (Google: "Error 400: invalid_request" on its own page, so we can't catch it on our
	 * side). The provider page shows it before redirecting, and flags groups that an active local
	 * grant already covers.
	 */
	incrementalAuthNote?: string;
	/** The redirect URI this app sends. It has to be registered exactly like this at the provider. */
	redirectUri?: string;
}

export interface PortabilityProvider extends ProviderInfo {
	authorizeUrl(opts: { groups: string[]; state: string; codeChallenge: string }): URL;
	/**
	 * Checks the consent request (and the client setup behind it) against the provider's published
	 * rules, so a request the provider will reject is caught here, with a reason, instead of on
	 * the provider's own error page.
	 */
	preflight?(groups: string[]): ConsentIssue[];
	exchangeCode(code: string, verifier: string): Promise<TokenSet>;
	refresh(tokens: TokenSet): Promise<TokenSet>;
	/** Which groups the user actually granted, and with which access type (partial consent!). */
	checkAccess(tokens: TokenSet): Promise<GrantedAccess>;
	/** One resource group per call (Google recommends this). */
	initiate(
		tokens: TokenSet,
		group: string,
		range?: TimeRange
	): Promise<{ jobId: string; accessType?: AccessType }>;
	getState(tokens: TokenSet, jobId: string): Promise<RemoteJobState>;
	/** Only FAILED jobs. Returns a NEW job id. */
	retry?(tokens: TokenSet, jobId: string): Promise<{ jobId: string }>;
	/** Only IN_PROGRESS jobs on time-based grants. */
	cancel?(tokens: TokenSet, jobId: string): Promise<void>;
	/** Revoke all grants for this user/app and clear exhausted scopes. */
	reset?(tokens: TokenSet): Promise<void>;
	/** ms until the next status poll, given how many polls have happened. */
	pollDelayMs(polls: number): number;
}

/** One row in the archive explorer, regardless of provider. */
export interface NormalizedRecord {
	time: string | null;
	title: string;
	product: string;
	url?: string;
	/** Entry path of an attached picture inside the archive, if the record references one. */
	image?: string;
	file: string;
}
