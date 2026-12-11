import type { RequestHandler } from './$types';
import { handleApi } from '#lib/server/mock-platform/platform.js';

// Catch-all so paths keep Google's exact shape, e.g. /v1/portabilityArchive:initiate
export const GET: RequestHandler = ({ request, params }) => handleApi(request, params.path);
export const POST: RequestHandler = ({ request, params }) => handleApi(request, params.path);
