import { dueJobs, pollJob } from './jobs';
import { purgeExpiredArchives } from './archive';
import { purgeExpiredMetaData } from '../meta/store';
import { purgeExpiredChirpData } from '../chirp/store';
import { keepIfImport } from '../chirp/imports';

const TICK_MS = 3_000;
const g = globalThis as unknown as { __dpPoller?: ReturnType<typeof setInterval> };

/**
 * Exports can take minutes to days, so polling must not depend on an open browser tab.
 * Each job carries its own `next_poll_at` (provider-specific backoff); this loop just picks up due jobs.
 */
export function startPoller() {
	if (g.__dpPoller) clearInterval(g.__dpPoller); // HMR-safe
	let running = false;
	let ticks = 0;
	const tick = async () => {
		if (running) return;
		running = true;
		try {
			for (const job of dueJobs())
				await keepIfImport(await pollJob(job, job.sessionId), job.sessionId);
			if (++ticks % 600 === 0) {
				purgeExpiredArchives();
				purgeExpiredMetaData();
				purgeExpiredChirpData();
			}
		} catch (e) {
			console.error('[poller]', e);
		} finally {
			running = false;
		}
	};
	g.__dpPoller = setInterval(() => void tick(), TICK_MS);
}
