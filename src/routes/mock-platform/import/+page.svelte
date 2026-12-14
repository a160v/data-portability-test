<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// What is ticked: the page's defaults until the user changes something (or a failed submit comes back).
	let changed = $state<string[] | null>(null);
	const defaults = $derived(data.categories.filter((c) => c.defaultOn).map((c) => c.group));
	const selected = $derived(changed ?? form?.groups ?? defaults);
	const toggle = (group: string, on: boolean) => {
		const others = selected.filter((g) => g !== group);
		changed = on ? [...others, group] : others;
	};

	const main = $derived(data.categories.filter((c) => c.defaultOn));
	const extras = $derived(data.categories.filter((c) => !c.defaultOn));
	const activityOn = $derived(selected.includes('myactivity.youtube'));
</script>

<svelte:head><title>Import from Google · Chirp</title></svelte:head>

{#snippet card(c: (typeof data.categories)[number])}
	<li>
		<label
			class="flex cursor-pointer gap-3 rounded-2xl border bg-white p-4 {selected.includes(c.group)
				? 'border-sky-500 ring-1 ring-sky-500'
				: 'border-sky-200 hover:border-sky-300'}"
		>
			<input
				type="checkbox"
				name="groups"
				value={c.group}
				checked={selected.includes(c.group)}
				onchange={(e) => toggle(c.group, e.currentTarget.checked)}
				class="mt-1 size-4 shrink-0 accent-sky-600"
			/>
			<span class="min-w-0 flex-1">
				<span class="flex flex-wrap items-center gap-2">
					<span class="font-semibold text-slate-900">{c.label}</span>
					<span class="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
						{c.product}
					</span>
					{#if c.sensitivity === 'restricted'}
						<span class="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
							Google marks this as restricted
						</span>
					{/if}
				</span>
				<span class="mt-1 block text-sm text-slate-700">{c.brings}</span>
				<span class="mt-1 block text-xs text-slate-500">
					Appears on Chirp as: <strong>{c.into}</strong>
				</span>
				{#if c.leavesOut}
					<span class="block text-xs text-slate-500">Left out: {c.leavesOut}</span>
				{/if}
				{#if c.alreadyAllowed}
					<span class="mt-1 block text-xs text-amber-700">
						You allowed this before. Google only lets an app ask once, so that permission is
						withdrawn first and you will be asked again.
					</span>
				{/if}
			</span>
		</label>
	</li>
{/snippet}

<h1 class="text-2xl font-bold text-slate-900">Import from Google</h1>
<p class="mt-2 max-w-2xl text-slate-600">
	Copy your content from Google to Chirp. You choose what comes over, Google asks for your
	permission, and you see exactly what was found before anything is added to your Chirp.
</p>

{#if data.denied}
	<p
		role="alert"
		class="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
	>
		You did not allow Chirp to copy your Google data ({data.denied}), so nothing was imported. You
		can change your mind and start again below.
	</p>
{/if}
{#if data.problem === 'exchange'}
	<p role="alert" class="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
		Google accepted your permission, but this app could not finish signing in ({data.detail}).
		Nothing was imported. If pressing the button again ends on a Google page saying “Error 400:
		invalid_request”, remove this app at
		<a href={data.manageUrl} target="_blank" rel="external noopener noreferrer" class="underline">
			your Google account's connections page
		</a>
		and try again.
	</p>
{/if}
{#if form?.error}
	<p role="alert" class="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
		{form.error}
		{#if form.needsRemoval}
			<a href={data.manageUrl} target="_blank" rel="external noopener noreferrer" class="underline">
				Open your Google account's connections page ↗
			</a>
		{/if}
	</p>
{/if}
{#if !data.available}
	<p class="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
		Importing from Google is not set up in this copy of the app yet: {data.unavailableReason ??
			'the Google client id and secret are missing.'}
		<a href={resolve('/(app)/providers/[provider]', { provider: 'google' })} class="underline">
			See what to set up
		</a>.
	</p>
{/if}
{#if data.inProgress}
	<p class="mt-5 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
		An import is already waiting for Google.
		<a
			href={resolve('/mock-platform/import/[id]', { id: data.inProgress })}
			class="font-semibold underline"
		>
			Go back to it
		</a>
	</p>
{/if}

<form method="POST" class="mt-8">
	<h2 class="text-sm font-semibold tracking-wide text-slate-500 uppercase">Recommended</h2>
	<ul class="mt-2 space-y-3">
		{#each main as c (c.group)}{@render card(c)}{/each}
	</ul>

	<details class="mt-8" open={extras.some((c) => selected.includes(c.group))}>
		<summary class="cursor-pointer text-sm font-semibold tracking-wide text-slate-500 uppercase">
			More from YouTube and Google Play (optional)
		</summary>
		<ul class="mt-3 space-y-3">
			{#each extras as c (c.group)}{@render card(c)}{/each}
		</ul>
	</details>

	{#if activityOn}
		<div class="mt-6 rounded-2xl border border-sky-200 bg-white p-4">
			<label class="block text-sm font-medium text-slate-800" for="period">
				How far back should watch and search history go?
			</label>
			<select
				id="period"
				name="period"
				class="mt-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
			>
				{#each data.periods as p (p.id)}
					<option value={p.id} selected={p.id === '12m'}>{p.label}</option>
				{/each}
			</select>
		</div>
	{/if}

	<div class="mt-8 flex flex-wrap items-center gap-4">
		<button
			disabled={!data.available || selected.length === 0}
			class="rounded-lg bg-sky-600 px-5 py-2.5 font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
		>
			Import from Google
		</button>
		<a href={resolve('/mock-platform')} class="text-sm text-slate-600 underline">Cancel</a>
	</div>
</form>

<details class="mt-6 text-sm text-slate-600">
	<summary class="cursor-pointer">Google showed “Error 400: invalid_request”?</summary>
	<div class="mt-2 space-y-2 rounded-xl border border-sky-200 bg-white p-4">
		<p>
			Google lets an app ask only once for the same kind of data. If you allowed Chirp before (also
			in an earlier copy of this app, or before its data was cleared), Google still remembers it and
			refuses to ask again, and this app cannot withdraw a permission it has no record of.
		</p>
		<p>
			Fix: open
			<a
				href={data.manageUrl}
				target="_blank"
				rel="external noopener noreferrer"
				class="text-sky-700 underline"
			>
				your Google account's connections page
			</a>, pick this app, choose “Delete all connections”, then press Import from Google again.
		</p>
		<p>
			If that does not help, the sentence above “Error 400” on Google's page names the real cause.
			One thing to check: the redirect address
			<code class="rounded bg-slate-100 px-1">{data.redirectUri}</code>
			must be listed, exactly like that, in your Google OAuth client.
		</p>
	</div>
</details>
