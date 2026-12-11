import type { PageServerLoad } from './$types';
import { env } from '#lib/server/env.js';

export const load: PageServerLoad = () => ({
	contactEmail: env.meta.contactEmail,
	retentionHours: env.archiveTtlHours
});
