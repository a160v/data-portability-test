import assert from 'node:assert/strict';
import {
	isTransient,
	retryTransient,
	RETRY_DELAYS_MS
} from '../src/lib/server/portability/transient.ts';

let n = 0;
const t = async (name: string, fn: () => Promise<void> | void) => {
	await fn();
	n++;
};
const http = (status: number) => Object.assign(new Error('x'), { status });
const noSleep =
	(log: number[] = []) =>
	(ms: number) => {
		log.push(ms);
		return Promise.resolve();
	};

await t('classifies errors', () => {
	for (const s of [500, 502, 503, 504]) assert.equal(isTransient(http(s)), true, String(s));
	for (const s of [400, 401, 403, 404, 409, 429])
		assert.equal(isTransient(http(s)), false, String(s));
	assert.equal(isTransient(new TypeError('fetch failed')), true);
	assert.equal(isTransient(new Error('boom')), false);
	assert.equal(isTransient(null), false);
	assert.equal(isTransient('500'), false);
});
await t('success first time: one call, no waiting', async () => {
	let calls = 0;
	const waits: number[] = [];
	const r = await retryTransient(
		() => {
			calls++;
			return Promise.resolve('ok');
		},
		[10, 20],
		noSleep(waits)
	);
	assert.deepEqual([r, calls, waits], ['ok', 1, []]);
});
await t('the real-world case: 500 once, then it works', async () => {
	let calls = 0;
	const waits: number[] = [];
	const r = await retryTransient(
		() => (++calls === 1 ? Promise.reject(http(500)) : Promise.resolve('job')),
		[10, 20],
		noSleep(waits)
	);
	assert.deepEqual([r, calls, waits], ['job', 2, [10]]);
});
await t('gives up after the retries and throws the last error', async () => {
	let calls = 0;
	const waits: number[] = [];
	await assert.rejects(
		retryTransient(
			() => Promise.reject(Object.assign(http(503), { n: ++calls })),
			[10, 20],
			noSleep(waits)
		),
		(e: { n: number }) => e.n === 3
	);
	assert.deepEqual([calls, waits], [3, [10, 20]]);
});
await t('quota / bad request / auth errors are NOT retried', async () => {
	for (const s of [400, 401, 429]) {
		let calls = 0;
		await assert.rejects(
			retryTransient(
				() => {
					calls++;
					return Promise.reject(http(s));
				},
				[10, 20],
				noSleep()
			)
		);
		assert.equal(calls, 1, String(s));
	}
});
await t('default delays stay short (request must not hang)', () => {
	assert.ok(RETRY_DELAYS_MS.reduce((a, b) => a + b, 0) <= 6000);
});
console.log(`${n} tests passed`);
