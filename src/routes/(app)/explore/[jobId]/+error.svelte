<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	const reauth = $derived(page.error?.reauth);
	// Same pre-selection the grant page uses for "Ask for these again": the provider page reads ?groups=.
	const askAgainQuery = $derived(`?groups=${encodeURIComponent(reauth?.groupId ?? '')}` as const);
</script>

<svelte:head><title>{reauth ? 'Access needed' : page.status} · Explore</title></svelte:head>

<a href={resolve('/(app)/exports')} class="text-sm text-slate-500 hover:underline">← Exports</a>

{#if reauth}
	<h1 class="mt-2 text-2xl font-bold">This export can't be opened any more</h1>
	<section class="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
		<p class="font-medium">{page.error?.message}</p>
		<p class="mt-2">
			The archive for <code>{reauth.groupId}</code> was never downloaded to this app, and the access
			it needs from {reauth.providerLabel} is no longer valid. One-time access comes with a short-lived
			token and no refresh token, so it can't be renewed.
		</p>
		<a
			href={resolve(`/(app)/providers/[provider]${askAgainQuery}`, { provider: reauth.provider })}
			class="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700"
		>
			Ask for <code>{reauth.groupId}</code> again →
		</a>
	</section>
	<p class="mt-3 text-xs text-slate-500">
		After you grant access again, start a new export. Once an archive has been downloaded, its local
		copy stays readable until it is purged, even after the token expires.
	</p>
{:else}
	<h1 class="mt-2 text-2xl font-bold">{page.status}</h1>
	<p class="mt-1 text-slate-600">{page.error?.message}</p>
{/if}
