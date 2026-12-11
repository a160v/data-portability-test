<script lang="ts">
	import { resolve } from '$app/paths';
	import MetaDeepLink from '#lib/components/meta/MetaDeepLink.svelte';
	import MetaInbox from '#lib/components/meta/MetaInbox.svelte';
	import MetaSetup from '#lib/components/meta/MetaSetup.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const steps = [
		[
			'You start it at Meta',
			'In Accounts Center → Export Your Information, you pick this app as the destination.'
		],
		[
			'Meta sends you here',
			'You approve what may be sent. Meta is the OAuth client; this app is the OAuth provider.'
		],
		[
			'Meta pushes the data',
			"Meta's worker exchanges the code, then POSTs every item to this app's importer API."
		],
		[
			'You stay in control',
			'See what arrived below, revoke the permission or delete the data any time.'
		]
	];
	const configured = $derived(
		data.setup.reachableByMeta && data.setup.clientSecretSet && data.setup.redirectUriCount > 0
	);
</script>

<svelte:head><title>Meta · Receive your data</title></svelte:head>

<a href={resolve('/(app)')} class="text-sm text-slate-500 hover:underline">← Overview</a>
<h1 class="mt-2 text-2xl font-bold">Meta</h1>
<p class="mt-1 max-w-3xl text-slate-600">
	Facebook, Instagram &amp; Threads. Here the data moves the other way round from Google: you don't
	ask Meta for an export, Meta <em>pushes</em> it to a destination you pick.
</p>
<p class="mt-1 text-sm">
	<a
		href="https://developers.facebook.com/documentation/data-portability"
		rel="external"
		target="_blank"
		class="text-indigo-700 hover:underline"
	>
		Meta's data portability docs ↗
	</a>
</p>

{#if data.returnedFromMeta}
	<div class="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
		Meta sent you back here. Transfers run on Meta's side and can take a while: reload this page to
		see what has arrived.
	</div>
{/if}

<ol class="mt-6 grid gap-3 sm:grid-cols-4">
	{#each steps as [title, text], i (title)}
		<li class="rounded-xl border border-slate-200 bg-white p-4">
			<p class="text-xs text-slate-400">{i + 1}</p>
			<h2 class="font-semibold">{title}</h2>
			<p class="mt-1 text-sm text-slate-600">{text}</p>
		</li>
	{/each}
</ol>
<p class="mt-3 max-w-3xl text-sm text-slate-500">
	Meta's documentation describes no API a third party can use to pull data. Being a registered
	destination is the only route it offers.
</p>

<section class="mt-8">
	<h2 class="text-sm font-semibold tracking-wide text-slate-500 uppercase">Start a transfer</h2>
	<div class="mt-3">
		<MetaDeepLink serviceId={data.setup.serviceId} returnUri={data.returnUri} />
	</div>
</section>

<section class="mt-8">
	<div class="flex items-end justify-between gap-3">
		<h2 class="text-sm font-semibold tracking-wide text-slate-500 uppercase">Received from Meta</h2>
		<a href={resolve('/(app)/inspector')} class="text-xs text-indigo-700 hover:underline">
			See the calls Meta made →
		</a>
	</div>
	<div class="mt-3">
		<MetaInbox
			verticals={data.verticals}
			grants={data.grants}
			items={data.items}
			summary={data.summary}
			usedBytes={data.usedBytes}
			quotaBytes={data.quotaBytes}
			retentionHours={data.retentionHours}
		/>
	</div>
</section>

{#if data.simulator}
	<section class="mt-8 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
		<h2 class="font-semibold text-indigo-900">Try it without Meta</h2>
		<p class="mt-1 text-sm text-indigo-900/80">
			Meta only lists destinations it has approved, so you can't run a real transfer on day one. The
			simulator plays Meta's side: it redirects you to the consent screen, exchanges the code,
			refreshes the token, pushes sample photos, posts and files to the importer API, and revokes
			the token, over real HTTP.
		</p>
		<a
			href={resolve('/(app)/meta/simulator')}
			class="mt-3 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
		>
			Open the simulator →
		</a>
	</section>
{/if}

<section class="mt-8">
	<details open={!configured} class="rounded-xl border border-slate-200 bg-white">
		<summary
			class="cursor-pointer px-4 py-3 text-sm font-semibold tracking-wide text-slate-500 uppercase"
		>
			Register this app with Meta
			<span
				class="ml-2 rounded-full px-2 py-0.5 text-xs font-normal normal-case {configured
					? 'bg-emerald-100 text-emerald-800'
					: 'bg-amber-100 text-amber-800'}"
			>
				{configured ? 'configured' : 'setup needed'}
			</span>
		</summary>
		<div class="border-t border-slate-100 p-4">
			<MetaSetup setup={data.setup} />
		</div>
	</details>
</section>
