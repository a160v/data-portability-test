<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import StateBadge from '#lib/components/StateBadge.svelte';
	import { getGrantDetail, startExports } from '#lib/remote/portability.remote.js';

	const grant = $derived(await getGrantDetail(page.params.id!));
	const granted = $derived([...grant.oneTime, ...grant.timeBased]);
	let results = $state<{ groupId: string; jobId?: string; error?: string }[]>([]);
	let busy = $state(false);

	async function start(groups?: string[]) {
		busy = true;
		try {
			results = await startExports({ grantId: grant.id, groups });
		} finally {
			busy = false;
		}
	}

	const askAgainQuery = $derived(
		`?${grant.missing.map((g) => `groups=${encodeURIComponent(g)}`).join('&')}` as const
	);
</script>

<svelte:head><title>Grant · {grant.providerLabel}</title></svelte:head>

<a href={resolve('/(app)/grants')} class="text-sm text-slate-500 hover:underline">← Grants</a>
<h1 class="mt-2 text-2xl font-bold">{grant.providerLabel} grant</h1>
<p class="text-sm text-slate-500">
	{grant.accessType ?? 'nothing granted'} · created {new Date(grant.createdAt).toLocaleString()}
	{#if grant.expiresAt}· refresh token expires {new Date(grant.expiresAt).toLocaleString()}{/if}
	{#if grant.revokedAt}· <span class="text-red-700">revoked</span>{/if}
</p>

<div class="mt-6 grid gap-4 md:grid-cols-2">
	<section class="rounded-xl border border-emerald-200 bg-white p-4">
		<h2 class="font-semibold text-emerald-800">Granted ({granted.length})</h2>
		<p class="text-xs text-slate-500">
			From <code>accessType:check</code>, not from what we asked for.
		</p>
		<ul class="mt-2 space-y-1 text-sm">
			{#each grant.oneTime as g (g)}<li>
					✅ {grant.groupLabels[g]} <span class="text-xs text-slate-500">one-time</span>
				</li>{/each}
			{#each grant.timeBased as g (g)}<li>
					✅ {grant.groupLabels[g]} <span class="text-xs text-slate-500">time-based</span>
				</li>{/each}
		</ul>
	</section>
	<section
		class="rounded-xl border bg-white p-4 {grant.missing.length
			? 'border-amber-200'
			: 'border-slate-200'}"
	>
		<h2 class="font-semibold {grant.missing.length ? 'text-amber-800' : 'text-slate-600'}">
			Not granted ({grant.missing.length})
		</h2>
		<p class="text-xs text-slate-500">
			Partial consent: the user unticked these. Explain what's missing and offer to ask again.
		</p>
		<ul class="mt-2 space-y-1 text-sm">
			{#each grant.missing as g (g)}<li>⛔ {grant.groupLabels[g]}</li>{/each}
		</ul>
		{#if grant.missing.length}
			<a
				href={resolve(`/(app)/providers/[provider]${askAgainQuery}`, { provider: grant.provider })}
				class="mt-3 inline-block text-sm text-indigo-700 hover:underline"
			>
				Ask for these again →
			</a>
		{/if}
	</section>
</div>

{#if !grant.revokedAt && granted.length}
	<section class="mt-6 rounded-xl border border-slate-200 bg-white p-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<h2 class="font-semibold">Start exports</h2>
				<p class="text-xs text-slate-500">
					One <code>portabilityArchive:initiate</code> per group.
					{#if grant.range}Time range: {grant.range.start?.slice(0, 10) ?? '…'} → {grant.range.end?.slice(
							0,
							10
						) ?? 'now'} (time-filter groups only).{/if}
				</p>
			</div>
			<button
				onclick={() => start()}
				disabled={busy}
				class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
			>
				{busy ? 'Starting…' : `Export all ${granted.length}`}
			</button>
		</div>
		{#if results.length}
			<ul class="mt-3 space-y-1 text-sm">
				{#each results as r (r.groupId)}
					<li>
						{#if r.jobId}✅ <code>{r.groupId}</code> → job
							<a
								href={resolve('/(app)/exports/[jobId]', { jobId: r.jobId })}
								class="text-indigo-700 hover:underline"
							>
								{r.jobId}
							</a>
						{:else}❌ <code>{r.groupId}</code>: <span class="text-red-700">{r.error}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

{#if grant.jobs.length}
	<section class="mt-6">
		<h2 class="font-semibold">Jobs from this grant</h2>
		<ul class="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
			{#each grant.jobs as j (j.id)}
				<li class="flex items-center justify-between px-4 py-2 text-sm">
					<a href={resolve('/(app)/exports/[jobId]', { jobId: j.id })} class="hover:underline">
						<code>{j.groupId}</code>
					</a>
					<StateBadge state={j.state} />
				</li>
			{/each}
		</ul>
	</section>
{/if}
