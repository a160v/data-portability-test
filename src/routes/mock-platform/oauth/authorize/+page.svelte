<script lang="ts">
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Chirp · Share your data</title></svelte:head>

<div class="mx-auto max-w-lg rounded-2xl border border-sky-200 bg-white p-8 shadow-sm">
	<p class="text-sm font-medium text-sky-700">Signed in as <strong>{data.handle}</strong></p>
	<h1 class="mt-2 text-2xl font-semibold text-slate-900">
		"Data Portability Workshop" wants a copy of your Chirp data
	</h1>
	<p class="mt-2 text-sm text-slate-600">
		Under the GDPR and the Digital Markets Act you can move your data to another service. Choose
		what to share and for how long. You can change this any time in Chirp settings.
	</p>

	<form method="POST" class="mt-6 space-y-6">
		<input type="hidden" name="query" value={page.url.searchParams.toString()} />

		<fieldset>
			<legend class="text-sm font-semibold text-slate-900">What to share</legend>
			<p class="text-xs text-slate-500">
				Untick anything you don't want to share (partial consent).
			</p>
			<ul class="mt-3 space-y-2">
				{#each data.requested as g (g.id)}
					<li>
						<label
							class="flex items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50"
						>
							<input
								type="checkbox"
								name="groups"
								value={g.id}
								checked
								class="mt-0.5 rounded text-sky-600"
							/>
							<span class="flex-1">
								<span class="block text-sm font-medium text-slate-900">{g.label}</span>
								<span class="block text-xs text-slate-500">{g.category} · <code>{g.id}</code></span>
							</span>
							{#if g.sensitivity === 'restricted'}
								<span class="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
									restricted
								</span>
							{/if}
						</label>
					</li>
				{/each}
			</ul>
		</fieldset>

		<fieldset>
			<legend class="text-sm font-semibold text-slate-900">For how long</legend>
			<div class="mt-2 grid grid-cols-3 gap-2 text-sm">
				{#each [['one-time', 'Once'], ['30', '30 days'], ['180', '180 days']] as [value, label] (value)}
					<label class="flex items-center gap-2 rounded-lg border border-slate-200 p-2">
						<input
							type="radio"
							name="duration"
							{value}
							checked={value === 'one-time'}
							class="text-sky-600"
						/>
						{label}
					</label>
				{/each}
			</div>
			<p class="mt-1 text-xs text-slate-500">
				30/180 days = continuous portability (DMA): new exports allowed periodically.
			</p>
		</fieldset>

		<div class="flex justify-end gap-3">
			<button
				name="decision"
				value="deny"
				class="rounded-lg px-4 py-2 text-sm text-slate-700 hover:bg-slate-100"
			>
				Cancel
			</button>
			<button
				name="decision"
				value="allow"
				class="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700"
			>
				Allow
			</button>
		</div>
	</form>
</div>
