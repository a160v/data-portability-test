<script lang="ts">
	import { resolve } from '$app/paths';
	import StateBadge from '#lib/components/StateBadge.svelte';
	import { getJobs } from '#lib/remote/portability.remote.js';

	const jobs = $derived(await getJobs());
	const pending = $derived(jobs.some((j) => j.state === 'in_progress'));

	// The server-side poller does the real work; the page just re-reads the DB while jobs are running.
	$effect(() => {
		if (!pending) return;
		const t = setInterval(() => void getJobs().refresh(), 3000);
		return () => clearInterval(t);
	});

	const ago = (t: number) => {
		const s = Math.round((Date.now() - t) / 1000);
		return s < 60
			? `${s}s ago`
			: s < 3600
				? `${Math.round(s / 60)}m ago`
				: new Date(t).toLocaleString();
	};
</script>

<svelte:head><title>Exports</title></svelte:head>

<h1 class="text-2xl font-bold">Export jobs</h1>
<p class="text-sm text-slate-600">
	Exports are asynchronous: minutes to days on Google. A server-side poller checks each job with
	backoff, so you can close this tab.
	{#if pending}<span class="text-amber-700">Auto-refreshing…</span>{/if}
</p>

{#if jobs.length === 0}
	<p class="mt-8 text-slate-500">
		No jobs yet. Start one from a <a
			href={resolve('/(app)/grants')}
			class="text-indigo-700 hover:underline"
		>
			grant
		</a>.
	</p>
{:else}
	<div class="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
		<table class="w-full text-left text-sm">
			<thead class="border-b border-slate-200 text-xs text-slate-500 uppercase">
				<tr>
					<th class="px-4 py-2">Group</th><th class="px-4 py-2">Provider</th><th class="px-4 py-2">
						State
					</th><th class="px-4 py-2">Access</th><th class="px-4 py-2">Started</th><th
						class="px-4 py-2"
					></th>
				</tr>
			</thead>
			<tbody>
				{#each jobs as j (j.id)}
					<tr class="border-b border-slate-100 last:border-0">
						<td class="px-4 py-2">
							<code>{j.groupId}</code>{#if j.parentJobId}<span class="ml-1 text-xs text-slate-500">
									retry #{j.retries}
								</span>{/if}
						</td>
						<td class="px-4 py-2">{j.provider}</td>
						<td class="px-4 py-2">
							<StateBadge state={j.state} />{#if j.error}<span
									class="ml-2 text-xs text-red-700"
									title={j.error}
								>
									⚠
								</span>{/if}
						</td>
						<td class="px-4 py-2 text-slate-600">{j.accessType}</td>
						<td class="px-4 py-2 text-slate-500">{ago(j.createdAt)}</td>
						<td class="px-4 py-2 text-right">
							<a
								href={resolve('/(app)/exports/[jobId]', { jobId: j.id })}
								class="text-indigo-700 hover:underline"
							>
								Details
							</a>
							{#if j.state === 'complete'}· <a
									href={resolve('/(app)/explore/[jobId]', { jobId: j.id })}
									class="text-indigo-700 hover:underline"
								>
									Explore
								</a>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
