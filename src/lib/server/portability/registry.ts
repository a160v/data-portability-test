import { error } from '@sveltejs/kit';
import type { HttpCtx } from '../http';
import type { PortabilityProvider, ProviderId, ProviderInfo } from './types';
import { googleProvider } from '../providers/google';
import { metaProvider } from '../providers/meta';
import { mockProvider } from '../providers/mock';

const factories: Record<ProviderId, (ctx: HttpCtx) => PortabilityProvider> = {
	mock: mockProvider,
	google: googleProvider,
	meta: metaProvider
};

export const PROVIDER_IDS = Object.keys(factories) as ProviderId[];

export function isProviderId(id: string): id is ProviderId {
	return id in factories;
}

/** Providers are created per call so every HTTP request is logged against the right session. */
export function getProvider(id: string, sessionId: string | null): PortabilityProvider {
	if (!isProviderId(id)) error(404, `Unknown provider "${id}"`);
	return factories[id]({ sessionId, provider: id });
}

/** Serializable subset for the UI. */
export function providerInfo(id: string): ProviderInfo {
	const p = getProvider(id, null);
	return {
		id: p.id,
		label: p.label,
		tagline: p.tagline,
		mode: p.mode ?? 'pull',
		legalBasis: p.legalBasis,
		docsUrl: p.docsUrl,
		available: p.available,
		unavailableReason: p.unavailableReason,
		maxScopesPerRequest: p.maxScopesPerRequest,
		resourceGroups: p.resourceGroups,
		renewalUrl: p.renewalUrl,
		manageConsentUrl: p.manageConsentUrl,
		incrementalAuthNote: p.incrementalAuthNote,
		redirectUri: p.redirectUri
	};
}
