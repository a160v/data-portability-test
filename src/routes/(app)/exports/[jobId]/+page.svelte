<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import StateBadge from '#lib/components/StateBadge.svelte';
	import { cancel, getJobDetail, refreshJob, retry } from '#lib/remote/portability.remote.js';

	const job = $derived(await getJobDetail(page.params.jobId!));
	let message = $state('');

	$effect(() => {
		if (job.state !== 'in_progress') return;
		const t = setInterval(() => void getJobDetail(job.id).refresh(), 3000);
		return () => clearInterval(t);
	});

	async function run(fn: () => Promise<unknown>, ok: string) {
		message = '';
		try {
			await fn();
			message = ok;
			await getJobDetail(job.id).refresh();
		} catch (e) {
			message = (e as { body?: { message?: string } }).body?.message ?? String(e);
		}
	}

	async function doRetry() {
		try {
			const newId = await retry(job.id);
			await goto(resolve('/(app)/exports/[jobId]', { jobId: newId }));
		} catch (e) {
			message = (e as { body?: { message?: string } }).body?.message ?? String(e);
		}
	}
</script>

<svelte:head><title>Job {job.groupId}</title></svelte:head>

<a href={resolve('/(app)/exports')} class="text-sm text-slate-500 hover:underline">← Exports</a>
<div class="mt-2 flex flex-wrap items-center gap-3">
	<h1 class="text-2xl font-bold"><code>{job.groupId}</code></h1>
	<StateBadge state={job.state} />
</div>
<p class="text-sm text-slate-500">
	{job.provider} · {job.accessType} · provider job id <code>{job.providerJobId}</code>
</p>

<div class="mt-6 flex flex-wrap gap-2 text-sm">
	<button
		onclick={() => run(() => refreshJob(job.id), 'Polled the provider.')}
		class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50"
	>
		Poll now
	</button>
	{#if job.state === 'failed'}
		<button
			onclick={doRetry}
			class="rounded-lg bg-indigo-600 px-3 py-1.5 text-white hover:bg-indigo-700"
		>
			Retry (new job id)
		</button>
	{/if}
	{#if job.state === 'in_progress' && job.accessType === 'time-based'}
		<button
			onclick={() => run(() => cancel(job.id), 'Cancelled.')}
			class="rounded-lg border border-red-200 px-3 py-1.5 text-red-700 hover:bg-red-50"
		>
			Cancel
		</button>
	{/if}
	{#if job.state === 'complete'}
		<a
			href={resolve('/(app)/explore/[jobId]', { jobId: job.id })}
			class="rounded-lg bg-indigo-600 px-3 py-1.5 text-white hover:bg-indigo-700"
		>
			Explore archive →
		</a>
	{/if}
</div>
{#if message}<p class="mt-3 rounded-lg bg-slate-100 p-3 text-sm">{message}</p>{/if}
{#if job.error}<p class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
		Last poll error: {job.error}
	</p>{/if}

{#if job.state === 'complete'}
	<section class="mt-6 rounded-xl border border-slate-200 bg-white p-4">
		<h2 class="font-semibold">Download ({job.urlCount} part{job.urlCount === 1 ? '' : 's'})</h2>
		<p class="text-xs text-slate-500">
			Signed URLs expire (Google: 6 h; data kept 14 days). If this server already holds a copy it
			hands you that; otherwise it fetches a fresh signed URL and streams the file through. The
			signed URL never reaches the browser, and downloading is always optional.
		</p>
		<ul class="mt-2 flex flex-wrap gap-2 text-sm">
			{#each Array.from({ length: job.urlCount }, (_, i) => i) as i (i)}
				<li>
					<a
						href={resolve('/(app)/exports/[jobId]/download/[part]', {
							jobId: job.id,
							part: String(i)
						})}
						class="rounded-lg border border-slate-200 px-3 py-1 hover:bg-slate-50"
					>
						part {i + 1} ↓
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="mt-6">
	<h2 class="text-sm font-semibold text-slate-500">Stored job record</h2>
	<pre
		class="mt-2 overflow-x-auto rounded-xl bg-slate-900 p-4 text-xs text-slate-100">{JSON.stringify(
			job,
			null,
			2
		)}</pre>
	<p class="mt-1 text-xs text-slate-500">
		Raw provider requests and responses are in the <a
			href={resolve('/(app)/inspector')}
			class="text-indigo-700 hover:underline"
		>
			HTTP inspector
		</a>.
	</p>
</section>
