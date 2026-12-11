import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolve } from '$app/paths';
import { env } from '#lib/server/env.js';
import { receiveCallback } from '#lib/server/meta/simulator.js';

/** The simulator's redirect_uri: where the consent screen sends the user back with ?code=…&state=… */
export const GET: RequestHandler = ({ url, locals }) => {
	if (!env.meta.simulator) error(404, 'The Meta simulator is disabled (META_SIMULATOR)');
	receiveCallback(locals.sessionId, url.searchParams);
	redirect(303, resolve('/(app)/meta/simulator'));
};
