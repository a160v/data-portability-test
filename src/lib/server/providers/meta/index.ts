import type { PortabilityProvider } from '../../portability/types';

const pushOnly = (): never => {
	throw new Error(
		'Meta is push-based: the user starts a transfer in Meta’s Export Your Information tool and Meta calls our endpoints. There is nothing to initiate or poll. See src/lib/server/meta and docs/META.md.'
	);
};

/**
 * Meta. Unlike Google's Data Portability API there is no documented way for a third party to PULL
 * a user's data. Meta's tool (Export Your Information, built on the Data Transfer Project) works
 * the other way round:
 *
 *   1. the user opens EYI in Accounts Center and picks a destination (this app, once Meta lists it)
 *   2. Meta sends the user to OUR OAuth authorize endpoint (Meta is the OAuth client)
 *   3. Meta's worker exchanges the code at OUR token endpoint
 *   4. Meta POSTs every item to OUR importer API (/meta/dtp/*), once or on a schedule
 *
 * So the PortabilityProvider pull methods don't apply. Everything lives in $lib/server/meta and
 * the routes under /meta; this adapter exists so Meta shows up next to the others.
 */
export function metaProvider(): PortabilityProvider {
	return {
		id: 'meta',
		label: 'Meta',
		tagline:
			'Facebook, Instagram & Threads. Meta pushes your data to this app when you start a transfer in its Export Your Information tool.',
		mode: 'receive',
		legalBasis: ['DMA Art. 6(9)', 'GDPR Art. 20'],
		docsUrl: 'https://developers.facebook.com/documentation/data-portability',
		available: true,
		maxScopesPerRequest: 10,
		resourceGroups: [],
		manageConsentUrl: 'https://accountscenter.facebook.com/info_and_permissions/dyi',
		authorizeUrl: pushOnly,
		exchangeCode: pushOnly,
		refresh: pushOnly,
		checkAccess: pushOnly,
		initiate: pushOnly,
		getState: pushOnly,
		pollDelayMs: () => 60 * 60_000
	};
}
