<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let chosen = $derived<string[]>(data.scopes.map((s) => s.scope));
</script>

<svelte:head><title>Allow {data.clientLabel} to send you data?</title></svelte:head>

<div class="mx-auto max-w-lg">
	<h1 class="text-2xl font-bold">Allow {data.clientLabel} to send data to this app?</h1>
	<p class="mt-2 text-sm text-slate-600">
		You started a transfer in <strong>{data.clientLabel}</strong>'s “Export Your Information” tool
		and picked this app as the destination. If you allow it, {data.clientLabel} may send the data below
		to this app, once or on the schedule you chose there. Nothing is sent until you submit the transfer
		on their side.
	</p>

	<form method="POST" class="mt-6 space-y-4">
		<input type="hidden" name="query" value={data.query} />

		<fieldset class="rounded-xl border border-slate-200 bg-white p-4">
			<legend class="px-1 text-sm font-semibold">Data this app may receive</legend>
			<div class="space-y-2">
				{#each data.scopes as s (s.scope)}
					<label class="flex items-start gap-3 rounded-lg border border-slate-100 p-2.5">
						<input
							type="checkbox"
							name="scopes"
							value={s.scope}
							bind:group={chosen}
							class="mt-0.5 rounded text-indigo-600"
						/>
						<span class="text-sm">
							<span class="block font-medium">{s.label}</span>
							<span class="block text-slate-600">{s.what}</span>
							<code class="text-xs text-slate-500">{s.scope}</code>
						</span>
					</label>
				{/each}
			</div>
			<p class="mt-3 text-xs text-slate-500">
				Untick anything you don't want to share: this app will refuse it even if {data.clientLabel}
				tries to send it.
			</p>
		</fieldset>

		<ul class="list-disc space-y-1 pl-5 text-sm text-slate-600">
			<li>Received data is deleted automatically after {data.retentionHours} hours.</li>
			<li>You can revoke this permission or delete the data at any time on the Meta page here.</li>
			<li>This app can't see who you are on {data.clientLabel}; it only receives what is sent.</li>
		</ul>

		<div class="flex items-center justify-end gap-3">
			<button
				name="decision"
				value="deny"
				class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50"
			>
				Deny
			</button>
			<button
				name="decision"
				value="allow"
				disabled={!chosen.length}
				class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
			>
				Allow
			</button>
		</div>
	</form>
</div>
