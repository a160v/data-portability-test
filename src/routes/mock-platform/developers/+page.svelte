<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const endpoints = [
		['GET', '/oauth/authorize', 'Consent screen: granular scopes + one-time / 30 / 180 days'],
		['POST', '/oauth/token', 'Code → tokens (PKCE). Refresh token only for time-based grants'],
		['POST', '/v1/accessType:check', 'Which groups were granted, and how'],
		['POST', '/v1/portabilityArchive:initiate', 'Start an async export of one resource group'],
		[
			'GET',
			'/v1/archiveJobs/{id}/portabilityArchiveState',
			'IN_PROGRESS | COMPLETE | FAILED | CANCELLED + signed URLs'
		],
		['POST', '/v1/archiveJobs/{id}:retry', 'Retry a FAILED job → new job id (max 3)'],
		['POST', '/v1/archiveJobs/{id}:cancel', 'Cancel an IN_PROGRESS time-based job, frees quota'],
		['POST', '/v1/authorization:reset', 'Revoke everything this app was granted'],
		['GET', '/archives/{id}/{part}?expires&signature', 'Signed, expiring download URL (6 h)']
	];
	const fmt = (t: number) => new Date(t).toLocaleString();
</script>

<svelte:head><title>Chirp · Developer portal</title></svelte:head>

<h1 class="text-3xl font-bold text-slate-900">Chirp Data Portability API</h1>
<p class="mt-2 max-w-2xl text-slate-700">
	Chirp is a fictional social network. Its API copies the shape of Google's Data Portability API on
	purpose: <strong>this is the minimum a platform has to build</strong> to offer continuous,
	authorised third-party portability. Code: <code>src/lib/server/mock-platform/</code>.
</p>

<section class="mt-8">
	<h2 class="text-lg font-semibold">Endpoints</h2>
	<div class="mt-3 overflow-x-auto rounded-xl border border-sky-200 bg-white">
		<table class="w-full text-left text-sm">
			<tbody>
				{#each endpoints as [m, p, d] (p)}
					<tr class="border-b border-slate-100 last:border-0">
						<td class="px-3 py-2 font-mono text-xs font-semibold text-sky-700">{m}</td>
						<td class="px-3 py-2 font-mono text-xs">/mock-platform{p}</td>
						<td class="px-3 py-2 text-slate-600">{d}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="mt-2 text-xs text-slate-500">
		Workshop timings: jobs finish after {data.jobSeconds}s (Google: minutes to days). Time-based
		cooldown is {data.cooldownSeconds}s (Google: 24 h). The <code>diagnostics.flaky</code> group fails
		on its first attempt so you can demo retry.
	</p>
</section>

<section class="mt-8">
	<h2 class="text-lg font-semibold">Resource groups</h2>
	<ul class="mt-3 grid gap-2 sm:grid-cols-2">
		{#each data.groups as g (g.id)}
			<li class="rounded-lg border border-sky-200 bg-white p-3 text-sm">
				<code class="font-semibold">{g.id}</code>
				<span class="block text-slate-600">{g.label}</span>
				<span class="text-xs text-slate-500">
					{g.sensitivity}{g.supportsTimeFilter ? ' · time filter' : ''}
				</span>
			</li>
		{/each}
	</ul>
</section>

<section class="mt-8">
	<h2 class="text-lg font-semibold">Connected apps (user settings)</h2>
	<p class="text-sm text-slate-600">
		What the user sees on the platform side. Revoking here invalidates the third party's tokens.
	</p>
	{#if data.grants.length === 0}
		<p class="mt-3 text-sm text-slate-500">No apps connected yet.</p>
	{:else}
		<ul class="mt-3 space-y-2">
			{#each data.grants as g (g.id)}
				<li
					class="flex items-center justify-between gap-4 rounded-lg border border-sky-200 bg-white p-3 text-sm"
				>
					<div>
						<span class="font-medium">Data Portability Workshop</span>
						<span class="text-slate-500">· {g.accessType} · {g.groups.join(', ')}</span>
						<span class="block text-xs text-slate-500">
							granted {fmt(g.createdAt)} · expires {fmt(g.expiresAt)}{g.revokedAt
								? ` · revoked ${fmt(g.revokedAt)}`
								: ''}
						</span>
					</div>
					{#if !g.revokedAt}
						<form method="POST" action="?/revoke" use:enhance>
							<input type="hidden" name="id" value={g.id} />
							<button
								class="rounded-lg border border-red-200 px-3 py-1 text-red-700 hover:bg-red-50"
							>
								Revoke
							</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
