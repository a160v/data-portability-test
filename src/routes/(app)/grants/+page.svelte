<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		deleteEverything,
		getGrants,
		resetAuthorization
	} from '#lib/remote/portability.remote.js';

	const grants = $derived(await getGrants());
	let message = $state('');

	async function reset(id: string) {
		if (!confirm('Revoke ALL grants this app holds for this user at the provider?')) return;
		try {
			const { atProvider } = await resetAuthorization(id);
			message = atProvider
				? 'Authorization reset at the provider. Tokens deleted locally.'
				: 'Tokens deleted locally, but the provider was not told: this grant has no usable token (one-time access expires after about an hour and cannot be renewed), so authorization:reset could not be called. Use "Manage at provider" to remove the app there.';
		} catch (e) {
			message = (e as { body?: { message?: string } }).body?.message ?? String(e);
		}
	}

	async function wipe() {
		if (
			!confirm(
				'Delete all grants, tokens, jobs, downloaded archives, Chirp content and logs for this session?'
			)
		)
			return;
		await deleteEverything();
		message = 'All local data for this session deleted.';
	}
</script>

<svelte:head><title>Grants</title></svelte:head>

<div class="flex flex-wrap items-end justify-between gap-4">
	<div>
		<h1 class="text-2xl font-bold">Grants</h1>
		<p class="text-sm text-slate-600">
			Consent the user gave to this app. The tokens are opaque: we never learn <em>who</em> the user is
			at the provider.
		</p>
	</div>
	<button
		onclick={wipe}
		class="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50"
	>
		Delete everything
	</button>
</div>

{#if message}<p class="mt-4 rounded-lg bg-slate-100 p-3 text-sm">{message}</p>{/if}

{#if grants.length === 0}
	<p class="mt-8 text-slate-500">
		No grants yet. <a href={resolve('/(app)')} class="text-indigo-700 hover:underline">
			Pick a provider
		</a>.
	</p>
{:else}
	<ul class="mt-6 space-y-3">
		{#each grants as g (g.id)}
			<li class="rounded-xl border border-slate-200 bg-white p-4">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<a
							href={resolve('/(app)/grants/[id]', { id: g.id })}
							class="font-semibold hover:underline"
						>
							{g.providerLabel}
						</a>
						<span class="ml-2 text-xs text-slate-500">{g.accessType ?? 'nothing granted'}</span>
						{#if g.revokedAt}<span class="ml-2 rounded bg-red-100 px-1.5 text-xs text-red-800">
								revoked
							</span>{/if}
						<p class="mt-1 text-sm text-slate-600">
							{[...g.oneTime, ...g.timeBased].join(', ') || '-'}
						</p>
						{#if g.missing.length}<p class="text-xs text-amber-700">
								not granted: {g.missing.join(', ')}
							</p>{/if}
						<p class="mt-1 text-xs text-slate-500">
							created {new Date(g.createdAt).toLocaleString()}
							{#if g.expiresAt}· expires {new Date(g.expiresAt).toLocaleString()}{/if}
						</p>
					</div>
					<div class="flex flex-wrap gap-2 text-sm">
						{#if g.renewalUrl && g.accessType === 'time-based'}
							<a
								href={g.renewalUrl}
								rel="external noopener"
								target="_blank"
								class="rounded-lg border border-slate-200 px-3 py-1 hover:bg-slate-50"
							>
								Renew
							</a>
						{/if}
						{#if g.manageConsentUrl}
							<a
								href={g.manageConsentUrl}
								rel="external noopener"
								target="_blank"
								class="rounded-lg border border-slate-200 px-3 py-1 hover:bg-slate-50"
							>
								Manage at provider
							</a>
						{/if}
						{#if !g.revokedAt}
							<button
								onclick={() => reset(g.id)}
								class="rounded-lg border border-red-200 px-3 py-1 text-red-700 hover:bg-red-50"
							>
								Reset authorization
							</button>
						{/if}
					</div>
				</div>
			</li>
		{/each}
	</ul>
{/if}
