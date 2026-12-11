<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const s = $derived(data.summary);
	const maxMonth = $derived(Math.max(1, ...s.byMonth.map((m) => m.count)));
	let filter = $state('');
	const shown = $derived(
		filter
			? s.records.filter((r) =>
					`${r.title} ${r.product}`.toLowerCase().includes(filter.toLowerCase())
				)
			: s.records
	);
	const kb = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);

	// Pictures come out of the archive through our own route (read in memory, sandboxed).
	const fileUrl = (path: string) =>
		`/explore/${data.job.id}/file/${path.split('/').map(encodeURIComponent).join('/')}`;
	const GALLERY_MAX = 60;

	let dialog = $state<HTMLDialogElement>();
	let viewing = $state<{ path: string; caption: string } | null>(null);
	function open(path: string, caption: string) {
		viewing = { path, caption };
		dialog?.showModal();
	}
</script>

<svelte:head><title>Explore · {data.job.groupId}</title></svelte:head>

<a
	href={resolve('/(app)/exports/[jobId]', { jobId: data.job.id })}
	class="text-sm text-slate-500 hover:underline"
>
	← Job
</a>
<h1 class="mt-2 text-2xl font-bold">Your <code>{data.job.groupId}</code> data</h1>
<p class="text-sm text-slate-500">
	{data.job.provider} · {s.files.length} files · {kb(s.totalBytes)} · {s.recordCount} records · local
	copy deleted {new Date(s.purgeAt).toLocaleString()}
</p>

<div class="mt-6 grid gap-4 md:grid-cols-3">
	<section class="rounded-xl border border-slate-200 bg-white p-4 md:col-span-2">
		<h2 class="text-sm font-semibold">Activity by month</h2>
		{#if s.byMonth.length}
			<div class="mt-3 flex h-32 items-end gap-1">
				{#each s.byMonth as m (m.month)}
					<div
						class="flex-1 rounded-t bg-indigo-400"
						style="height: {(m.count / maxMonth) * 100}%"
						title="{m.month}: {m.count}"
					></div>
				{/each}
			</div>
			<div class="mt-1 flex justify-between text-xs text-slate-500">
				<span>{s.byMonth[0].month}</span><span>{s.byMonth.at(-1)?.month}</span>
			</div>
		{:else}
			<p class="mt-2 text-sm text-slate-500">No timestamped records in this archive.</p>
		{/if}
	</section>
	<section class="rounded-xl border border-slate-200 bg-white p-4">
		<h2 class="text-sm font-semibold">By product</h2>
		<ul class="mt-2 space-y-1 text-sm">
			{#each s.byProduct as p (p.product)}<li class="flex justify-between">
					<span>{p.product}</span><span class="text-slate-500">{p.count}</span>
				</li>{/each}
		</ul>
	</section>
</div>

{#if s.images.length}
	<section class="mt-4 rounded-xl border border-slate-200 bg-white p-4">
		<h2 class="text-sm font-semibold">
			Pictures in this archive <span class="font-normal text-slate-500">({s.images.length})</span>
		</h2>
		<p class="text-xs text-slate-500">
			Attachments referenced by the records (<code>imageFile</code>), shown straight from the ZIP.
		</p>
		<ul class="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6">
			{#each s.images.slice(0, GALLERY_MAX) as path (path)}
				<li>
					<button
						class="group block w-full overflow-hidden rounded-lg bg-slate-100"
						onclick={() => open(path, path)}
						title={path}
					>
						<img
							src={fileUrl(path)}
							alt={path}
							loading="lazy"
							class="aspect-square w-full object-cover transition group-hover:scale-105"
						/>
					</button>
				</li>
			{/each}
		</ul>
		{#if s.images.length > GALLERY_MAX}
			<p class="mt-2 text-xs text-slate-500">Showing the first {GALLERY_MAX}.</p>
		{/if}
	</section>
{/if}

<section class="mt-4 rounded-xl border border-slate-200 bg-white p-4">
	<h2 class="text-sm font-semibold">Files in the archive</h2>
	<p class="text-xs text-slate-500">Read in memory, never extracted to disk (untrusted ZIP).</p>
	<ul class="mt-2 grid gap-1 text-xs sm:grid-cols-2">
		{#each s.files as f (f.name)}<li class="flex justify-between gap-2 font-mono">
				<span class="truncate">{f.name}</span><span class="text-slate-500">{kb(f.bytes)}</span>
			</li>{/each}
	</ul>
</section>

<section class="mt-4 rounded-xl border border-slate-200 bg-white p-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 class="text-sm font-semibold">
			Records <span class="font-normal text-slate-500">(first {s.records.length})</span>
		</h2>
		<input
			bind:value={filter}
			placeholder="Filter…"
			class="rounded-md border-slate-300 py-1 text-sm"
		/>
	</div>
	<ul class="mt-2 divide-y divide-slate-100 text-sm">
		{#each shown as r, i (i)}
			<li class="flex flex-wrap items-center justify-between gap-2 py-1.5">
				<span class="flex items-center gap-3">
					{#if r.image}
						<button
							class="shrink-0 overflow-hidden rounded-md bg-slate-100"
							onclick={() => r.image && open(r.image, r.title)}
							aria-label="View picture larger"
						>
							<img
								src={fileUrl(r.image)}
								alt={r.title}
								loading="lazy"
								class="size-12 object-cover"
							/>
						</button>
					{/if}
					<span>
						{#if r.url}<a
								href={r.url}
								target="_blank"
								rel="external noopener noreferrer"
								class="hover:underline"
							>
								{r.title}
							</a>{:else}{r.title}{/if}
					</span>
				</span>
				<span class="text-xs text-slate-500">
					{r.product} · {r.time ? new Date(r.time).toLocaleString() : '-'}
				</span>
			</li>
		{/each}
	</ul>
</section>

<dialog
	bind:this={dialog}
	onclose={() => (viewing = null)}
	class="m-auto max-w-3xl rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/60"
>
	{#if viewing}
		<img src={fileUrl(viewing.path)} alt={viewing.caption} class="w-full" />
		<div class="flex items-center justify-between gap-4 p-4">
			<p class="min-w-0 truncate text-sm text-slate-700">{viewing.caption}</p>
			<form method="dialog">
				<button class="rounded-lg border border-slate-200 px-3 py-1 text-sm hover:bg-slate-50">
					Close
				</button>
			</form>
		</div>
	{/if}
</dialog>
