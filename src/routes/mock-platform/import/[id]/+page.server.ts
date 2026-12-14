import { fail, isHttpError, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { IMPORT_CATEGORIES } from '#lib/chirp/catalog.js';
import { env } from '#lib/server/env.js';
import {
	checkNow,
	discardImport,
	getImport,
	importProgress,
	previewImport,
	retryGroup,
	runImport,
	type GroupPreview
} from '#lib/server/chirp/imports.js';

const labelOf = (group: string) => IMPORT_CATEGORIES.find((c) => c.group === group)?.label ?? group;

/** What went wrong, in words for the person looking at the page. */
function why(e: unknown): string {
	if (isHttpError(e)) return e.body.message;
	const msg = e instanceof Error ? e.message : String(e);
	// The one-time access Google gave expires after about an hour and cannot be renewed.
	return /\b(401|403|410)\b|expired|invalid_grant|unauthenticated/i.test(msg)
		? 'Google’s one-time access has expired before the files could be copied. Start the import again to get a fresh permission.'
		: msg;
}

/** Steps 2 and 3: wait for Google's exports, then review what came back and add it to Chirp. */
export const load: PageServerLoad = async ({ params, locals, depends }) => {
	depends('chirp:import');
	const sid = locals.sessionId;
	const imp = getImport(params.id, sid);
	if (imp.status === 'awaiting_consent') redirect(303, '/mock-platform/import');

	const rows = importProgress(sid, imp).map((p) => ({
		...p,
		label: labelOf(p.group),
		// "500 INTERNAL ..." and the like: Google's side, usually gone a minute later.
		transient: 'error' in p && !!p.error && /^5\d\d\b/.test(p.error)
	}));
	const pending = rows.some((r) => r.state === 'in_progress');

	let preview: GroupPreview[] = [];
	let previewError: string | null = null;
	if (imp.status === 'collecting' && !pending && rows.some((r) => r.state === 'complete')) {
		try {
			preview = await previewImport(sid, imp);
		} catch (e) {
			previewError = why(e);
		}
	}

	return {
		id: imp.id,
		status: imp.status,
		counts: imp.counts,
		rows,
		pending,
		preview,
		previewError,
		retentionHours: env.archiveTtlHours
	};
};

export const actions: Actions = {
	check: async ({ params, locals }) => {
		try {
			await checkNow(locals.sessionId, getImport(params.id, locals.sessionId));
		} catch (e) {
			return fail(502, { error: why(e) });
		}
	},
	retry: async ({ params, request, locals }) => {
		const sid = locals.sessionId;
		const value = (await request.formData()).get('group');
		const group = typeof value === 'string' ? value : '';
		try {
			await retryGroup(sid, getImport(params.id, sid), group);
		} catch (e) {
			return fail(isHttpError(e) ? e.status : 500, { error: `${labelOf(group)}: ${why(e)}` });
		}
	},
	import: async ({ params, request, locals }) => {
		const sid = locals.sessionId;
		const imp = getImport(params.id, sid);
		const chosen = (await request.formData()).getAll('groups').map(String);
		let added: number;
		try {
			const counts = await runImport(sid, imp, chosen);
			added = counts.added + (counts.profile ? 1 : 0);
		} catch (e) {
			return fail(isHttpError(e) ? e.status : 500, { error: why(e) });
		}
		redirect(303, added ? `/mock-platform?imported=${added}` : '/mock-platform');
	},
	discard: ({ params, locals }) => {
		discardImport(locals.sessionId, getImport(params.id, locals.sessionId));
		redirect(303, '/mock-platform/import');
	}
};
