<script lang="ts">
	import { getHttpLog } from '#lib/remote/portability.remote.js';

	const log = $derived(await getHttpLog());
	let open = $state<number | null>(null);
	const statusColor = (s: number | null) =>
		!s
			? 'text-red-700'
			: s < 300
				? 'text-emerald-700'
				: s < 500
					? 'text-amber-700'
					: 'text-red-700';
</script>

<svelte:head><title>HTTP inspector</title></svelte:head>

<div class="flex items-end justify-between gap-4">
	<div>
		<h1 class="text-2xl font-bold">HTTP inspector</h1>
		<p class="text-sm text-slate-600">
			Every call this app made to a provider, and every call a provider (Meta) made to this app,
			newest first. Tokens, codes and URL signatures are redacted.
		</p>
	</div>
	<button
		onclick={() => getHttpLog().refresh()}
		class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
	>
		Refresh
	</button>
</div>

{#if log.length === 0}
	<p class="mt-8 text-slate-500">Nothing yet. Set <code>DEV_INSPECTOR=1</code> and run a flow.</p>
{:else}
	<ul
		class="mt-6 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white font-mono text-xs"
	>
		{#each log as l (l.id)}
			<li>
				<button
					class="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50"
					onclick={() => (open = open === l.id ? null : l.id)}
				>
					<span
						class="w-14 text-center text-[10px] font-semibold uppercase {l.direction === 'in'
							? 'rounded bg-violet-100 text-violet-800'
							: 'text-slate-400'}"
						title={l.direction === 'in' ? 'Received: someone called this app' : 'Sent by this app'}
					>
						{l.direction === 'in' ? '← in' : 'out →'}
					</span>
					<span class="w-10 font-semibold">{l.method}</span>
					<span class="w-10 {statusColor(l.status)}">{l.status ?? 'ERR'}</span>
					<span class="flex-1 truncate">{l.url}</span>
					<span class="text-slate-400">{l.ms}ms</span>
				</button>
				{#if open === l.id}
					<div class="grid gap-2 bg-slate-50 p-3 md:grid-cols-2">
						<div>
							<p class="mb-1 text-slate-500">request</p>
							<pre class="overflow-x-auto rounded bg-slate-900 p-2 text-slate-100">{l.request ??
									'(empty)'}</pre>
						</div>
						<div>
							<p class="mb-1 text-slate-500">response</p>
							<pre
								class="max-h-96 overflow-auto rounded bg-slate-900 p-2 text-slate-100">{l.response ??
									'(empty)'}</pre>
						</div>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
