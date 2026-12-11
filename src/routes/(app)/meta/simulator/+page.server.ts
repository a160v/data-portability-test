import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { env } from '#lib/server/env.js';
import {
	exchangeCode,
	pushSamples,
	refreshTokens,
	resetSim,
	revokeToken,
	simView,
	startAuthorize
} from '#lib/server/meta/simulator.js';

/** The simulator mints tokens for a built-in OAuth client: only available when explicitly enabled. */
function guard() {
	if (!env.meta.simulator) error(404, 'The Meta simulator is disabled (META_SIMULATOR)');
}

export const load: PageServerLoad = ({ locals }) => {
	guard();
	return { sim: simView(locals.sessionId) };
};

export const actions: Actions = {
	start: ({ locals }) => {
		guard();
		redirect(303, startAuthorize(locals.sessionId));
	},
	exchange: async ({ locals, url }) => {
		guard();
		await exchangeCode(locals.sessionId, url.origin);
	},
	refresh: async ({ locals, url }) => {
		guard();
		await refreshTokens(locals.sessionId, url.origin);
	},
	push: async ({ locals, url }) => {
		guard();
		await pushSamples(locals.sessionId, url.origin);
	},
	revoke: async ({ locals, url }) => {
		guard();
		await revokeToken(locals.sessionId, url.origin);
	},
	reset: ({ locals }) => {
		guard();
		resetSim(locals.sessionId);
	}
};
