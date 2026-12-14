/**
 * Google's own APIs now and then answer a correct request with "500 INTERNAL" or "503
 * UNAVAILABLE". The Data Portability docs call such failures transient and say the work can be
 * retried without a new consent. Nothing here depends on the database or the network, so it can be
 * tested on its own.
 */

/** A failure that is worth trying again: the server's fault (500, 502, 503, 504) or a dropped connection. */
export function isTransient(e: unknown): boolean {
	if (!e || typeof e !== 'object') return false;
	const status = (e as { status?: unknown }).status;
	if (typeof status === 'number') return status === 500 || (status >= 502 && status <= 504);
	// fetch() itself failed (connection reset, DNS, timeout): no response at all.
	return e instanceof TypeError;
}

/** Wait times between attempts: 1 try + 2 retries, about 5 seconds in the worst case. */
export const RETRY_DELAYS_MS = [1_500, 3_500];

/**
 * Run `fn`; if it fails in a transient way, wait and run it again (see RETRY_DELAYS_MS). Any other
 * error is thrown at once, and so is the last transient one when the attempts are used up.
 */
export async function retryTransient<T>(
	fn: () => Promise<T>,
	delaysMs: number[] = RETRY_DELAYS_MS,
	sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await fn();
		} catch (e) {
			if (attempt >= delaysMs.length || !isTransient(e)) throw e;
			await sleep(delaysMs[attempt]);
		}
	}
}
