<script lang="ts">
	import {
		DATE_RANGES,
		FORMATS,
		SCHEDULES,
		SECTIONS,
		buildDeepLink,
		type MetaPlatform
	} from '#lib/meta/deeplink.js';

	let { serviceId, returnUri }: { serviceId: string; returnUri: string } = $props();

	let platform = $state<MetaPlatform>('facebook');
	let selected = $state<string[]>([]);
	let format = $state<(typeof FORMATS)[number]>('JSON');
	let dateRange = $state('ALL_TIME');
	let start = $state('');
	let end = $state('');
	let schedule = $state('ONE_TIME');
	let copied = $state(false);

	const link = $derived(
		buildDeepLink({
			platform,
			serviceId,
			sections: selected,
			format,
			dateRange,
			start,
			end,
			schedule,
			redirectUri: returnUri
		})
	);

	async function copy() {
		await navigator.clipboard.writeText(link);
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}
</script>

<div class="rounded-xl border border-slate-200 bg-white p-5">
	<div class="flex flex-wrap gap-2">
		{#each ['facebook', 'instagram'] as const as p (p)}
			<button
				type="button"
				onclick={() => (platform = p)}
				class="rounded-full border px-3 py-1 text-sm capitalize {platform === p
					? 'border-indigo-600 bg-indigo-50 font-medium text-indigo-700'
					: 'border-slate-300 text-slate-600 hover:bg-slate-50'}"
			>
				{p}
			</button>
		{/each}
	</div>

	<fieldset class="mt-4">
		<legend class="text-sm font-semibold">
			Data to preselect <span class="font-normal text-slate-500">(optional)</span>
		</legend>
		<div class="mt-2 grid gap-1.5 sm:grid-cols-3">
			{#each SECTIONS[platform] as s (s.value)}
				<label class="flex items-center gap-2 text-sm">
					<input
						type="checkbox"
						value={s.value}
						bind:group={selected}
						class="rounded text-indigo-600"
					/>
					{s.label}
				</label>
			{/each}
		</div>
	</fieldset>

	<div class="mt-4 grid gap-4 sm:grid-cols-3">
		<label class="text-sm">
			<span class="block font-semibold">Format</span>
			<select bind:value={format} class="mt-1 w-full rounded-md border-slate-300 text-sm">
				{#each FORMATS as f (f)}<option value={f}>{f}</option>{/each}
			</select>
		</label>
		<label class="text-sm">
			<span class="block font-semibold">Date range</span>
			<select bind:value={dateRange} class="mt-1 w-full rounded-md border-slate-300 text-sm">
				{#each DATE_RANGES as [v, label] (v)}<option value={v}>{label}</option>{/each}
			</select>
		</label>
		<label class="text-sm">
			<span class="block font-semibold">Schedule</span>
			<select bind:value={schedule} class="mt-1 w-full rounded-md border-slate-300 text-sm">
				{#each SCHEDULES as [v, label] (v)}<option value={v}>{label}</option>{/each}
			</select>
		</label>
	</div>

	{#if dateRange === 'CUSTOM'}
		<div class="mt-3 flex flex-wrap gap-4 text-sm">
			<label>
				From <input
					type="date"
					bind:value={start}
					class="ml-1 rounded-md border-slate-300 text-sm"
				/>
			</label>
			<label>
				To <input type="date" bind:value={end} class="ml-1 rounded-md border-slate-300 text-sm" />
			</label>
		</div>
	{/if}

	<p class="mt-5 text-xs font-semibold tracking-wide text-slate-500 uppercase">Link into Meta</p>
	<code class="mt-1 block rounded-lg bg-slate-900 p-3 text-xs break-all text-slate-100">
		{link}
	</code>

	<div class="mt-3 flex flex-wrap items-center gap-3">
		<a
			href={link}
			target="_blank"
			rel="external noopener"
			class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
		>
			Open in Meta ↗
		</a>
		<button
			type="button"
			onclick={copy}
			class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
		>
			{copied ? 'Copied' : 'Copy link'}
		</button>
	</div>

	<ul class="mt-4 list-disc space-y-1 pl-5 text-xs text-slate-500">
		{#if !serviceId}
			<li class="text-amber-700">
				<code>META_SERVICE_ID</code> isn't set, so the link uses a placeholder
				<code>import_service</code>.
			</li>
		{/if}
		<li>
			Until Meta activates this app as a destination, only people in the app's Business Account see
			it in Export Your Information.
		</li>
		<li>
			The transfer is started and submitted on Meta's side. This app only receives what Meta pushes.
		</li>
	</ul>
</div>
