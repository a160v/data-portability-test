<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const sim = $derived(data.sim);

	let busy = $state(false);
	let open = $state<number | null>(null);
	const statusColor = (s: number | null) =>
		!s
			? 'text-red-700'
			: s < 300
				? 'text-emerald-700'
				: s < 500
					? 'text-amber-700'
					: 'text-red-700';

	const steps = $derived([
		{
			action: 'start',
			title: '1. Send the user to the consent screen',
			note: 'GET /meta/oauth/authorize',
			enabled: true,
			done: sim.hasCode || sim.hasAccessToken
		},
		{
			action: 'exchange',
			title: '2. Exchange the code for tokens',
			note: 'POST /meta/oauth/token (authorization_code)',
			enabled: sim.hasCode,
			done: sim.hasAccessToken
		},
		{
			action: 'refresh',
			title: '3. Refresh the access token',
			note: 'POST /meta/oauth/token (refresh_token)',
			enabled: sim.hasRefreshToken,
			done: false
		},
		{
			action: 'push',
			title: '4. Push sample data',
			note: 'POST /meta/dtp/media, /social-posts, /blobs, /calendar',
			enabled: sim.hasAccessToken,
			done: false
		},
		{
			action: 'revoke',
			title: '5. Revoke the token',
			note: 'POST /meta/oauth/revoke',
			enabled: sim.hasAccessToken,
			done: false
		}
	]);
</script>

<svelte:head><title>Meta simulator</title></svelte:head>

<a href={resolve('/(app)/providers/meta')} class="text-sm text-slate-500 hover:underline">← Meta</a>
<h1 class="mt-2 text-2xl font-bold">Meta simulator</h1>
<p class="mt-1 max-w-3xl text-slate-600">
	Plays Meta's side of a transfer against this app's own endpoints, over real HTTP. In reality Meta
	starts all of this after you submit a transfer in Export Your Information. Work through the steps
	in order, then look at the <a
		class="text-indigo-700 hover:underline"
		href={resolve('/(app)/providers/meta')}
	>
		received data
	</a>
	and the
	<a class="text-indigo-700 hover:underline" href={resolve('/(app)/inspector')}>HTTP inspector</a>.
</p>

{#if sim.error}
	<div class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
		The consent screen sent back an error: <code>{sim.error}</code>
	</div>
{/if}

<ol class="mt-6 space-y-2">
	{#each steps as s (s.action)}
		<li
			class="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3"
		>
			<div>
				<p class="font-medium">
					{s.title}
					{#if s.done}<span class="ml-1 text-emerald-600">✓</span>{/if}
				</p>
				<p class="text-xs text-slate-500"><code>{s.note}</code></p>
			</div>
			<form
				method="POST"
				action="?/{s.action}"
				use:enhance={() => {
					busy = true;
					return async ({ update }) => {
						await update();
						busy = false;
					};
				}}
			>
				<button
					disabled={!s.enabled || busy}
					class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
				>
					Run
				</button>
			</form>
		</li>
	{/each}
</ol>

<div class="mt-3 flex items-center justify-between text-xs text-slate-500">
	<p>
		Scope granted: {sim.scope ? sim.scope : 'none yet'}. After step 5, run step 4 or 3 again to see
		<code>session_invalidated</code> and <code>invalid_grant</code>.
	</p>
	<form method="POST" action="?/reset" use:enhance>
		<button class="text-slate-600 hover:underline">Reset simulator</button>
	</form>
</div>

<h2 class="mt-8 text-sm font-semibold tracking-wide text-slate-500 uppercase">Calls</h2>
{#if !sim.calls.length}
	<p class="mt-2 text-sm text-slate-500">Nothing yet.</p>
{:else}
	<ul
		class="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white font-mono text-xs"
	>
		{#each sim.calls as c, i (c.at + c.label + i)}
			<li>
				<button
					class="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50"
					onclick={() => (open = open === i ? null : i)}
				>
					<span class="w-10 {statusColor(c.status)}">{c.status ?? 'ERR'}</span>
					<span class="w-72 shrink-0 truncate font-sans text-sm">{c.label}</span>
					<span class="flex-1 truncate text-slate-500">{c.url}</span>
				</button>
				{#if open === i}
					<div class="grid gap-2 bg-slate-50 p-3 md:grid-cols-2">
						<div>
							<p class="mb-1 text-slate-500">request</p>
							<pre
								class="max-h-80 overflow-auto rounded bg-slate-900 p-2 text-slate-100">{c.request}</pre>
						</div>
						<div>
							<p class="mb-1 text-slate-500">response</p>
							<pre
								class="max-h-80 overflow-auto rounded bg-slate-900 p-2 text-slate-100">{c.response}</pre>
						</div>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
