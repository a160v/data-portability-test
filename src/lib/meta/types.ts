/** Shapes shared between the Meta page's server load and its components. */
export interface SetupInfo {
	baseUrl: string;
	/** https and not localhost: Meta's servers must be able to reach us. */
	reachableByMeta: boolean;
	oauthUrl: string;
	tokenUrl: string;
	revokeUrl: string;
	adapterEndpoint: string;
	scopes: string[];
	clientId: string;
	clientSecretSet: boolean;
	redirectUriCount: number;
	appId: string;
	serviceId: string;
	contactEmail: string;
	privacyUrl: string;
	securityUrl: string;
}
