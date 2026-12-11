// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		interface Error {
			message: string;
			/** Set when the user can fix this by granting access again (expired one-time token, revoked grant). */
			reauth?: { provider: string; providerLabel: string; groupId: string };
		}
		interface Locals {
			/** Anonymous workshop session id (see $lib/server/session.ts). */
			sessionId: string;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
