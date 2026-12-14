<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const laws = [
		{
			name: 'GDPR Art. 20',
			who: 'Every controller',
			what: 'Users can get their data in a structured, machine-readable format and have it sent to another service.'
		},
		{
			name: 'DMA Art. 6(9)',
			who: 'Gatekeepers (Alphabet, Meta, …)',
			what: 'Free, continuous and real-time portability, with tools for authorised third parties.'
		},
		{
			name: 'EU Data Act',
			who: 'Connected products, data holders, cloud',
			what: 'Access and sharing of product/service data, and cloud switching (applies from Sept 2025).'
		}
	];
	const steps = [
		'Pick data',
		'Consent at the platform',
		'Check what was granted',
		'Start async export',
		'Poll job state',
		'Download signed URLs',
		'Explore & import'
	];
</script>

<svelte:head><title>Data Portability Workshop</title></svelte:head>

<section>
	<h1 class="text-3xl font-bold tracking-tight">Move your data, the way EU law intends</h1>
</section>

<section
	class="mt-6 flex flex-wrap items-center gap-4 rounded-xl border border-sky-200 bg-sky-50 p-5"
>
	<div class="min-w-0 flex-1">
		<h2 class="font-semibold text-sky-900">Try it with your own content</h2>
		<p class="mt-1 text-sm text-sky-900/80">
			Bring your public YouTube videos and your Google Play library from Google to Chirp, the mock
			platform in this app. You choose what comes over and review it first.
		</p>
	</div>
	<a
		href={resolve('/mock-platform/import')}
		class="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
	>
		Import from Google
	</a>
</section>

<section class="mt-8 grid gap-4 sm:grid-cols-3">
	{#each laws as law (law.name)}
		<div class="rounded-xl border border-slate-200 bg-white p-4">
			<h2 class="font-semibold">{law.name}</h2>
			<p class="text-xs text-indigo-700">{law.who}</p>
			<p class="mt-2 text-sm text-slate-600">{law.what}</p>
		</div>
	{/each}
</section>

<section class="mt-8">
	<h2 class="text-sm font-semibold tracking-wide text-slate-500 uppercase">The flow</h2>
	<ol class="mt-3 flex flex-wrap gap-2 text-sm">
		{#each steps as s, i (s)}
			<li class="rounded-full border border-slate-200 bg-white px-3 py-1">
				<span class="text-slate-400">{i + 1}.</span>
				{s}
			</li>
		{/each}
	</ol>
</section>

<section class="mt-8">
	<h2 class="text-sm font-semibold tracking-wide text-slate-500 uppercase">Providers</h2>
	<div class="mt-3 grid gap-4 sm:grid-cols-2">
		{#each data.providers.filter((p) => p.id !== 'mock') as p (p.id)}
			<div
				class="flex flex-col rounded-xl border bg-white p-5 {p.available
					? 'border-slate-200'
					: 'border-dashed border-slate-300 opacity-75'}"
			>
				<h3 class="text-lg font-semibold">{p.label}{p.id === 'meta' ? ' (Soon)' : ''}</h3>
				<p class="mt-1 flex-1 text-sm text-slate-600">{p.tagline}</p>
				<p class="mt-3 text-xs text-slate-500">{p.legalBasis.join(' · ')}</p>
				{#if p.available}
					<a
						href={resolve('/(app)/providers/[provider]', { provider: p.id })}
						class="mt-4 rounded-lg bg-indigo-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-indigo-700"
					>
						{p.mode === 'receive' ? 'Open →' : 'Start →'}
					</a>
				{:else}
					<p class="mt-4 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
						{p.unavailableReason}
					</p>
				{/if}
			</div>
		{/each}
	</div>
</section>
