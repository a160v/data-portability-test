<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// While Google is still preparing an export, look again every few seconds.
	$effect(() => {
		if (!data.pending) return;
		const timer = setInterval(() => void invalidate('chirp:import'), 6000);
		return () => clearInterval(timer);
	});

	const done = $derived(data.status === 'done');
	const ready = $derived(data.rows.filter((r) => r.state === 'complete').length);
	const failed = $derived(
		data.rows.filter(
			(r) => r.state === 'failed' || r.state === 'cancelled' || r.state === 'not_started'
		)
	);

	const size = (n: number | null) =>
		n === null
			? ''
			: n >= 1024 ** 3
				? `${(n / 1024 ** 3).toFixed(1)} GB`
				: n >= 1024 ** 2
					? `${(n / 1024 ** 2).toFixed(1)} MB`
					: `${Math.max(1, Math.round(n / 1024))} KB`;
	const day = (t: string | null) =>
		t
			? new Date(t).toLocaleDateString('en-GB', {
					day: 'numeric',
					month: 'short',
					year: 'numeric',
					timeZone: 'UTC'
				})
			: '';

	let chosen = $state<Record<string, boolean>>({});
	const isChosen = (group: string, fallback: boolean) => chosen[group] ?? fallback;
</script>

<svelte:head><title>Import from Google · Chirp</title></svelte:head>

<h1 class="text-2xl font-bold text-slate-900">
	{done
		? 'Import finished'
		: data.pending
			? 'Google is preparing your content'
			: 'Review what Google sent'}
</h1>

{#if form?.error}
	<p role="alert" class="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
		{form.error}
	</p>
{/if}

<!-- one row per kind of content -->
<ul class="mt-5 space-y-3">
	{#each data.rows as r (r.group)}
		<li class="rounded-2xl border border-sky-200 bg-white p-4">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="font-semibold text-slate-900">{r.label}</span>
				{#if r.state === 'complete'}
					<span class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs text-emerald-800">
						Ready
					</span>
				{:else if r.state === 'in_progress'}
					<span class="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs text-sky-800">
						Google is preparing it…
					</span>
				{:else if r.state === 'waiting'}
					<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
						Waiting
					</span>
				{:else if r.state === 'not_granted'}
					<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
						Not allowed at Google
					</span>
				{:else}
					<span class="rounded-full bg-red-100 px-2.5 py-0.5 text-xs text-red-800">
						{r.state === 'cancelled' ? 'Cancelled' : 'Failed'}
					</span>
				{/if}
			</div>
			{#if r.state === 'not_granted'}
				<p class="mt-1 text-sm text-slate-600">
					You unticked this on Google's permission screen, so Chirp did not ask for it.
				</p>
			{:else if r.state === 'not_started' || r.state === 'failed'}
				<p class="mt-1 text-sm text-red-800">{r.error ?? 'Google could not prepare this.'}</p>
				{#if r.transient}
					<p class="mt-1 text-sm text-slate-600">
						This is a problem on Google's side, not with your permission. It is often gone a minute
						later, so trying again is safe: you do not have to sign in again.
					</p>
				{/if}
				<form method="POST" action="?/retry" use:enhance class="mt-3">
					<input type="hidden" name="group" value={r.group} />
					<button
						class="rounded-lg border border-sky-300 px-3 py-1.5 text-sm text-sky-800 hover:bg-sky-50"
					>
						Try again
					</button>
				</form>
			{/if}

			<!-- The ZIP is a courtesy copy: Chirp reads it for you, nobody has to download it. -->
			{#if r.state === 'complete' && 'zip' in r && r.zip.length}
				<div class="mt-3 flex flex-wrap items-center gap-2 border-t border-sky-100 pt-3 text-sm">
					<span class="text-slate-500">Optional: keep a copy of Google's ZIP file</span>
					{#each r.zip as z (z.part)}
						<a
							href={resolve('/(app)/exports/[jobId]/download/[part]', {
								jobId: r.jobId,
								part: String(z.part)
							})}
							data-sveltekit-reload
							class="rounded-lg border border-sky-300 px-3 py-1 text-sky-800 hover:bg-sky-50"
						>
							Download ZIP{r.zip.length > 1
								? ` (part ${z.part + 1} of ${r.zip.length})`
								: ''}{z.bytes ? ` · ${size(z.bytes)}` : ''}
						</a>
					{/each}
				</div>
			{/if}
		</li>
	{/each}
</ul>

{#if data.pending}
	<div class="mt-5 flex flex-wrap items-center gap-3 text-sm text-slate-600">
		<p>
			This page updates by itself. Small exports take seconds; videos can take a few minutes. You
			can leave and come back from the Chirp menu.
		</p>
		<form method="POST" action="?/check" use:enhance>
			<button class="rounded-lg border border-sky-300 px-3 py-1.5 text-sky-800 hover:bg-sky-50">
				Check now
			</button>
		</form>
	</div>
{/if}

{#if done && data.counts}
	<section
		class="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900"
	>
		<p class="font-semibold">
			{data.counts.added} item{data.counts.added === 1 ? '' : 's'} added to your Chirp{data.counts
				.profile
				? ' and your profile updated'
				: ''}.
		</p>
		{#if data.counts.duplicates}
			<p class="mt-1">{data.counts.duplicates} were already there and were not added again.</p>
		{/if}
		<a
			href={resolve('/mock-platform')}
			class="mt-3 inline-block rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700"
		>
			See your Chirp
		</a>
	</section>
{:else if !data.pending}
	{#if data.previewError}
		<p
			role="alert"
			class="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
		>
			{data.previewError}
		</p>
	{/if}

	{#if data.preview.length}
		<form method="POST" action="?/import" class="mt-6">
			<h2 class="text-lg font-semibold text-slate-900">What Chirp found</h2>
			<p class="mt-1 text-sm text-slate-600">
				Nothing has been added yet. Untick anything you do not want on Chirp.
			</p>
			<ul class="mt-3 space-y-3">
				{#each data.preview as p (p.group)}
					{@const has = p.items > 0 || p.profile !== null}
					<li class="rounded-2xl border border-sky-200 bg-white p-4">
						<label class="flex items-start gap-3">
							<input
								type="checkbox"
								name="groups"
								value={p.group}
								disabled={!has}
								checked={isChosen(p.group, has)}
								onchange={(e) => (chosen[p.group] = e.currentTarget.checked)}
								class="mt-1 size-4 accent-sky-600"
							/>
							<span class="min-w-0 flex-1">
								<span class="font-semibold text-slate-900">{p.label}</span>
								<span class="ml-1 text-sm text-slate-600">
									{#if p.profile}
										will become your Chirp profile
									{:else}
										· {p.items} item{p.items === 1 ? '' : 's'}{p.withPictures
											? ` (${p.withPictures} with pictures)`
											: ''}
									{/if}
								</span>
							</span>
						</label>
						{#if p.profile}
							<p class="mt-2 ml-7 text-sm text-slate-700">
								<strong>{p.profile.name}</strong>
								<span class="text-slate-500">{p.profile.handle}</span>
								{#if p.profile.bio}<span class="block text-slate-600">{p.profile.bio}</span>{/if}
							</p>
						{/if}
						{#if p.sample.length}
							<ul class="mt-2 ml-7 space-y-1 text-sm text-slate-700">
								{#each p.sample as s, i (i)}
									<li class="truncate">
										{s.text}{#if s.time}<span class="text-slate-400"> · {day(s.time)}</span>{/if}
									</li>
								{/each}
								{#if p.items > p.sample.length}
									<li class="text-slate-400">and {p.items - p.sample.length} more</li>
								{/if}
							</ul>
						{/if}
						{#each p.notes as note, i (i)}
							<p class="mt-1 ml-7 text-xs text-slate-500">{note}</p>
						{/each}
						{#if p.skipped}
							<p class="mt-1 ml-7 text-xs text-slate-500">
								{p.skipped} row{p.skipped === 1 ? '' : 's'} could not be read and
								{p.skipped === 1 ? 'was' : 'were'} skipped.
							</p>
						{/if}
					</li>
				{/each}
			</ul>
			<div class="mt-5 flex flex-wrap items-center gap-3">
				<button class="rounded-lg bg-sky-600 px-5 py-2.5 font-semibold text-white hover:bg-sky-700">
					Add to my Chirp
				</button>
			</div>
		</form>
	{:else if !data.previewError}
		<p class="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
			{ready
				? 'Google sent files, but Chirp found nothing in them it can use.'
				: failed.length
					? 'None of the exports could be prepared.'
					: 'Nothing was prepared.'}
		</p>
	{/if}

	<form method="POST" action="?/discard" class="mt-4 flex flex-wrap items-center gap-3 text-sm">
		<button class="rounded-lg border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50">
			Discard this import
		</button>
		<span class="text-slate-500">
			Deletes Chirp's working copy of Google's files now. Otherwise it is deleted after {data.retentionHours}
			hours.
		</span>
	</form>
{/if}
