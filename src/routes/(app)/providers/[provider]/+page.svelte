<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const p = $derived(data.provider);

	// Writable derived: resets when navigating with new ?groups=, but the checkboxes can still change it.
	let selected = $derived<string[]>([...data.preselected]);

	const categories = $derived([...new Set(p.resourceGroups.map((g) => g.category))]);
	const anyTimeFilter = $derived(
		selected.some((id) => p.resourceGroups.find((g) => g.id === id)?.supportsTimeFilter)
	);
	const tooMany = $derived(selected.length > p.maxScopesPerRequest);

	// Groups an active local grant already covers: the provider may refuse to consent to them again.
	const granted = $derived(new Set(data.alreadyGranted));
	const overlap = $derived(selected.filter((id) => granted.has(id)));

	const errors = $derived(data.issues.filter((i) => i.level === 'error'));
	const warnings = $derived(data.issues.filter((i) => i.level === 'warn'));
	// Same request again, but without the local "already granted" filter.
	const forceHref = $derived(
		`/auth/${p.id}/start?${data.covered.map((g) => `groups=${encodeURIComponent(g)}`).join('&')}&force=1`
	);
</script>

<svelte:head><title>{p.label} · Choose data</title></svelte:head>

<a href={resolve('/(app)')} class="text-sm text-slate-500 hover:underline">← Overview</a>
<h1 class="mt-2 text-2xl font-bold">{p.label}</h1>
<p class="mt-1 max-w-3xl text-slate-600">{p.tagline}</p>
<p class="mt-1 text-sm">
	<a
		href={p.docsUrl}
		rel="external"
		class="text-indigo-700 hover:underline"
		target={p.docsUrl.startsWith('http') ? '_blank' : undefined}
	>
		API docs
	</a>
</p>

{#if data.denied}
	<div class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
		The user declined at the consent screen (<code>{data.denied}</code>). Nothing was shared. That
		is a valid outcome your UX must handle.
	</div>
{/if}

{#if data.problem === 'exchange'}
	<div
		class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
		role="alert"
	>
		<p class="font-medium">
			{p.label} recorded your consent, but this app could not finish signing in.
		</p>
		<p class="mt-1">Reason from {p.label}: <code>{data.detail || 'no detail'}</code></p>
		<p class="mt-1">
			{p.label} now remembers a consent that this app holds no token for, so it cannot undo it.
			{#if p.incrementalAuthNote}Asking again will most likely end in "Error 400: invalid_request".
				Remove this app at {p.label} first{/if}
			{#if p.manageConsentUrl}
				(<a
					href={p.manageConsentUrl}
					rel="external noopener"
					target="_blank"
					class="font-medium underline"
				>
					Manage at provider
				</a>){/if}, and check the client secret and the redirect URI below.
		</p>
	</div>
{/if}

{#if data.covered.length}
	<div
		class="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
		role="status"
	>
		You already hold a {p.label} grant for
		{#each data.covered as id, i (id)}{i ? ', ' : ''}<code>{id}</code>{/each}, and {p.label} refuses to
		ask for the same scopes twice, so nothing was requested. Use that grant from the
		<a href={resolve('/(app)/grants')} class="font-medium underline">Grants page</a>, or reset it
		there to start over. If you removed the app at {p.label} yourself,
		<a href={forceHref} rel="external" class="font-medium underline">ask {p.label} anyway</a>.
	</div>
{/if}

{#if p.available && errors.length}
	<div
		class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
		role="alert"
	>
		<p class="font-medium">{p.label} would reject this request. Fix before continuing:</p>
		<ul class="mt-1 list-disc space-y-1 pl-5">
			{#each errors as i (i.message)}<li>{i.message}</li>{/each}
		</ul>
	</div>
{/if}

{#if p.available && warnings.length}
	<div
		class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
		role="note"
	>
		<ul class="list-disc space-y-1 pl-5">
			{#each warnings as i (i.message)}<li>{i.message}</li>{/each}
		</ul>
	</div>
{/if}

{#if p.available && p.redirectUri}
	<details class="mt-4 rounded-lg border border-slate-200 bg-white p-3 text-sm">
		<summary class="cursor-pointer font-medium">What must match at {p.label}</summary>
		<ul class="mt-2 list-disc space-y-1 pl-5 text-slate-600">
			<li>
				Authorized redirect URI, character for character: <code class="break-all">
					{p.redirectUri}
				</code>
			</li>
			{#if p.id === 'google'}
				<li>
					OAuth client type "Web application", with the client id and secret in <code>.env</code>.
				</li>
				<li>
					Data Portability API enabled for the project, and its scopes added to the consent screen.
				</li>
				<li>
					While the app is in Testing, the Google account must be listed as a test user. It has to
					be a personal account of an adult in a supported region.
				</li>
				<li>
					Every request we send is in the <a
						href={resolve('/(app)/inspector')}
						class="text-indigo-700 hover:underline"
					>
						HTTP inspector
					</a>.
				</li>
			{/if}
		</ul>
	</details>
{/if}

{#if !p.available}
	<div class="mt-6 rounded-lg border border-slate-200 bg-white p-4 text-sm">
		{p.unavailableReason}
	</div>
{:else}
	{#if p.incrementalAuthNote}
		<div
			class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
			role="note"
		>
			{p.incrementalAuthNote}
			{#if p.manageConsentUrl}
				<a
					href={p.manageConsentUrl}
					rel="external noopener"
					target="_blank"
					class="font-medium underline"
				>
					Manage at provider
				</a>
			{/if}
		</div>
	{/if}

	{#if overlap.length}
		<div
			class="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
			role="alert"
		>
			You already have an active {p.label} grant that covers
			{#each overlap as id, i (id)}{i ? ', ' : ''}<code>{id}</code>{/each}. {p.label} refuses to grant
			the same scopes twice, so {overlap.length === 1 ? 'it' : 'they'} will be left out of the request.
			To ask again, reset that grant on the
			<a href={resolve('/(app)/grants')} class="font-medium underline">Grants page</a> first.
		</div>
	{/if}

	<form method="GET" action="/auth/{p.id}/start" class="mt-6 space-y-6">
		{#each categories as cat (cat)}
			<fieldset class="rounded-xl border border-slate-200 bg-white p-4">
				<legend class="px-1 text-sm font-semibold">{cat}</legend>
				<div class="grid gap-2 sm:grid-cols-2">
					{#each p.resourceGroups.filter((g) => g.category === cat) as g (g.id)}
						<label
							class="flex items-start gap-3 rounded-lg border border-slate-100 p-2.5 hover:bg-slate-50"
						>
							<input
								type="checkbox"
								name="groups"
								value={g.id}
								bind:group={selected}
								class="mt-0.5 rounded text-indigo-600"
							/>
							<span class="flex-1 text-sm">
								<span class="block font-medium">{g.label}</span>
								<code class="text-xs text-slate-500">{g.id}</code>
							</span>
							<span class="flex flex-col items-end gap-1">
								{#if granted.has(g.id)}<span class="rounded bg-red-100 px-1.5 text-xs text-red-800">
										already granted
									</span>{/if}
								{#if g.sensitivity === 'restricted'}<span
										class="rounded bg-amber-100 px-1.5 text-xs text-amber-800"
									>
										restricted
									</span>{/if}
								{#if g.supportsTimeFilter}<span
										class="rounded bg-indigo-50 px-1.5 text-xs text-indigo-700"
									>
										time filter
									</span>{/if}
							</span>
						</label>
					{/each}
				</div>
			</fieldset>
		{/each}

		<fieldset class="rounded-xl border border-slate-200 bg-white p-4" disabled={!anyTimeFilter}>
			<legend class="px-1 text-sm font-semibold">
				Time range <span class="font-normal text-slate-500">(optional)</span>
			</legend>
			<p class="text-xs text-slate-500">
				Only applied to groups marked "time filter". For continuous sync, reuse the last <code>
					exportTime
				</code> as the next start.
			</p>
			<div class="mt-2 flex flex-wrap gap-4 text-sm">
				<label>
					From <input type="date" name="start" class="ml-1 rounded-md border-slate-300 text-sm" />
				</label>
				<label>
					To <input type="date" name="end" class="ml-1 rounded-md border-slate-300 text-sm" />
				</label>
			</div>
		</fieldset>

		<div class="flex items-center justify-between gap-4">
			<p class="text-sm {tooMany ? 'text-red-700' : 'text-slate-500'}">
				{selected.length} selected{tooMany
					? `: max ${p.maxScopesPerRequest} per consent request, so ask in batches`
					: ''}
			</p>
			<button
				disabled={!selected.length || tooMany}
				class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
			>
				Continue to {p.label} consent →
			</button>
		</div>
	</form>
{/if}
