import type { RequestHandler } from './$types';
import { tokenEndpoint } from '#lib/server/mock-platform/platform.js';

export const POST: RequestHandler = async ({ request }) =>
	tokenEndpoint(new URLSearchParams(await request.text()));
