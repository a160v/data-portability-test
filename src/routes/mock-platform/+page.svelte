<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Tab =
		'videos' | 'library' | 'posts' | 'photos' | 'comments' | 'people' | 'activity' | 'apps';

	const photos = $derived(data.posts.filter((p) => p.imageUrl));
	const tabs = $derived<{ id: Tab; label: string; count?: number }[]>([
		{ id: 'videos', label: 'Videos', count: data.videos.length },
		{ id: 'library', label: 'Library', count: data.library.length },
		{ id: 'posts', label: 'Posts', count: data.posts.length },
		{ id: 'photos', label: 'Photos', count: photos.length },
		{ id: 'comments', label: 'Comments', count: data.comments.length },
		{ id: 'people', label: 'People', count: data.following.length },
		{ id: 'activity', label: 'Activity', count: data.watch.length + data.search.length },
		{ id: 'apps', label: 'Connected apps', count: data.grants.filter((g) => !g.revokedAt).length }
	]);

	// Open on the first tab that has something in it, until the user picks one.
	let picked = $state<Tab | null>(null);
	const tab = $derived<Tab>(
		picked ?? tabs.find((t) => t.id !== 'apps' && (t.count ?? 0) > 0)?.id ?? 'videos'
	);

	// Library: filter by what kind of thing it is (app, book, movie, …).
	let libraryType = $state('');
	const libraryTypes = $derived([
		...new Set(data.library.map((i) => String(i.meta?.Type ?? '')).filter(Boolean))
	]);
	const libraryShown = $derived(
		libraryType ? data.library.filter((i) => i.meta?.Type === libraryType) : data.library
	);

	let dialog = $state<HTMLDialogElement>();
	let viewing = $state<(typeof data.posts)[number] | null>(null);
	function open(post: (typeof data.posts)[number]) {
		viewing = post;
		dialog?.showModal();
	}

	// Fixed locale + UTC so the server render and the browser agree.
	const day = (t: string | number | null) =>
		t === null
			? ''
			: new Date(t).toLocaleDateString('en-GB', {
					day: 'numeric',
					month: 'short',
					year: 'numeric',
					timeZone: 'UTC'
				});
	const when = (t: number) =>
		new Date(t).toLocaleString('en-GB', {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'UTC'
		}) + ' UTC';
	const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
	// First letter of the first and last word: "Ada Lovelace" -> "AL".
	const initials = (name: string) => {
		const words = name.split(' ').filter(Boolean);
		return (
			(words[0]?.[0] ?? '') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')
		).toUpperCase();
	};
	const asText = (v: string | string[]) => (Array.isArray(v) ? v.join(' · ') : v);

	let confirmDelete = $state(false);
</script>

<svelte:head><title>Chirp · {data.profile.name}</title></svelte:head>

{#snippet avatar(name: string, handle: string, size: string)}
	<span
		class="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white {size}"
		style="background: hsl({hue(handle)} 55% 45%)"
	>
		{initials(name)}
	</span>
{/snippet}

{#snippet more(meta: Record<string, string | string[]> | null)}
	{#if meta && Object.keys(meta).length}
		<details class="mt-2 text-sm">
			<summary class="cursor-pointer text-sky-700 hover:underline">
				All details ({Object.keys(meta).length})
			</summary>
			<dl
				class="mt-2 grid gap-x-4 gap-y-1 rounded-lg bg-sky-50 p-3 text-xs sm:grid-cols-[14rem_1fr]"
			>
				{#each Object.entries(meta) as [label, value] (label)}
					<dt class="font-medium break-words text-slate-500">{label}</dt>
					<dd class="break-words text-slate-800">{asText(value)}</dd>
				{/each}
			</dl>
		</details>
	{/if}
{/snippet}

{#if data.imported}
	<p
		role="status"
		class="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
	>
		Done. {data.imported} item{data.imported === 1 ? '' : 's'} from Google
		{data.imported === 1 ? 'is' : 'are'} now on your Chirp.
	</p>
{/if}

<!-- profile header -->
<section class="flex flex-wrap items-center gap-5 rounded-2xl border border-sky-200 bg-white p-6">
	{@render avatar(data.profile.name, data.profile.handle, 'size-20 text-2xl')}
	<div class="min-w-0 flex-1">
		<h1 class="text-2xl font-bold text-slate-900">{data.profile.name}</h1>
		<p class="text-sm text-slate-500">
			{data.profile.handle} · joined {day(data.profile.joinedAt)}{data.profile.country
				? ` · ${data.profile.country}`
				: ''}
		</p>
		{#if data.profile.bio}<p class="mt-2 text-slate-700">{data.profile.bio}</p>{/if}
	</div>
	<dl class="flex gap-6 text-center text-sm">
		<div>
			<dt class="text-slate-500">Videos</dt>
			<dd class="text-lg font-semibold">{data.counts.video}</dd>
		</div>
		<div>
			<dt class="text-slate-500">Library</dt>
			<dd class="text-lg font-semibold">{data.counts.library}</dd>
		</div>
		<div>
			<dt class="text-slate-500">Following</dt>
			<dd class="text-lg font-semibold">{data.counts.following}</dd>
		</div>
	</dl>
</section>

{#if data.empty}
	<section class="mt-6 rounded-2xl border border-sky-200 bg-white p-8 text-center">
		<h2 class="text-xl font-semibold text-slate-900">Your Chirp is empty</h2>
		<p class="mx-auto mt-2 max-w-xl text-slate-600">
			Nothing here yet. Bring your content over from Google: your public YouTube videos with all
			their details, and what is in your Google Play library (apps, books, movies and more).
		</p>
		<a
			href={resolve('/mock-platform/import')}
			class="mt-5 inline-block rounded-lg bg-sky-600 px-5 py-2.5 font-semibold text-white hover:bg-sky-700"
		>
			Import from Google
		</a>
		<p class="mt-3 text-xs text-slate-500">
			You choose what comes over and review it before anything is added.
		</p>
	</section>
{/if}

<!-- tabs -->
<div
	role="tablist"
	aria-label="Your Chirp"
	class="mt-6 flex flex-wrap gap-1 border-b border-sky-200"
>
	{#each tabs as t (t.id)}
		<button
			role="tab"
			aria-selected={tab === t.id}
			onclick={() => (picked = t.id)}
			class="-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm {tab === t.id
				? 'border-sky-600 font-semibold text-sky-800'
				: 'border-transparent text-slate-600 hover:bg-sky-100'}"
		>
			{t.label}{#if t.count !== undefined}<span class="ml-1 text-xs text-slate-400">
					{t.count}
				</span>{/if}
		</button>
	{/each}
</div>

<div role="tabpanel" class="mt-6">
	{#if tab === 'videos'}
		{#if data.videos.length === 0}
			<p class="text-sm text-slate-500">No videos yet.</p>
		{:else}
			<ul class="mx-auto max-w-2xl space-y-4">
				{#each data.videos as v (v.id)}
					<li class="rounded-2xl border border-sky-200 bg-white p-4">
						<div class="flex items-start justify-between gap-3">
							<h2 class="font-semibold text-slate-900">{v.title}</h2>
							{#if v.meta?.Duration}
								<span class="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
									{v.meta.Duration}
								</span>
							{/if}
						</div>
						<p class="text-xs text-slate-500">
							{day(v.time)}{v.meta?.['Video Category']
								? ` · ${asText(v.meta['Video Category'])}`
								: ''}
						</p>
						{#if v.body}
							<p class="mt-2 line-clamp-4 text-sm whitespace-pre-line text-slate-700">{v.body}</p>
						{/if}
						{#if v.url}
							<a
								href={v.url}
								target="_blank"
								rel="external noopener noreferrer"
								class="mt-2 inline-block text-sm text-sky-700 hover:underline"
							>
								Watch on YouTube ↗
							</a>
						{/if}
						{@render more(v.meta)}
					</li>
				{/each}
			</ul>
		{/if}
	{:else if tab === 'library'}
		{#if data.library.length === 0}
			<p class="text-sm text-slate-500">Nothing in your library yet.</p>
		{:else}
			{#if libraryTypes.length > 1}
				<div class="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by type">
					{#each ['', ...libraryTypes] as type (type)}
						<button
							onclick={() => (libraryType = type)}
							aria-pressed={libraryType === type}
							class="rounded-full border px-3 py-1 text-sm {libraryType === type
								? 'border-sky-600 bg-sky-600 text-white'
								: 'border-sky-200 bg-white text-slate-700 hover:bg-sky-50'}"
						>
							{type || 'All'}
						</button>
					{/each}
				</div>
			{/if}
			<ul class="grid gap-3 sm:grid-cols-2">
				{#each libraryShown as item (item.id)}
					<li class="rounded-2xl border border-sky-200 bg-white p-4">
						<h2 class="font-semibold break-words text-slate-900">{item.title}</h2>
						<p class="mt-0.5 text-xs text-slate-500">
							{[item.meta?.Type, item.meta?.Source, day(item.time)]
								.map((v) => (v === undefined ? '' : asText(v)))
								.filter(Boolean)
								.join(' · ')}
						</p>
						{#if item.url}
							<a
								href={item.url}
								target="_blank"
								rel="external noopener noreferrer"
								class="mt-2 inline-block text-sm text-sky-700 hover:underline"
							>
								Open on Google Play ↗
							</a>
						{/if}
						{@render more(item.meta)}
					</li>
				{/each}
			</ul>
		{/if}
	{:else if tab === 'posts'}
		{#if data.posts.length === 0}
			<p class="text-sm text-slate-500">No posts yet.</p>
		{:else}
			<ul class="mx-auto max-w-xl space-y-5">
				{#each data.posts as p (p.id)}
					<li class="overflow-hidden rounded-2xl border border-sky-200 bg-white">
						<div class="flex items-center gap-3 p-4">
							{@render avatar(data.profile.name, data.profile.handle, 'size-9 text-xs')}
							<div class="text-sm">
								<span class="font-semibold">{data.profile.name}</span>
								<span class="block text-xs text-slate-500">{day(p.time)}</span>
							</div>
						</div>
						{#if p.body}<p class="px-4 pb-3 whitespace-pre-line text-slate-800">{p.body}</p>{/if}
						{#if p.imageUrl}
							<button class="block w-full" onclick={() => open(p)} aria-label="View picture larger">
								<img
									src={p.imageUrl}
									alt={p.body || 'Picture from a post'}
									loading="lazy"
									class="aspect-[4/3] w-full object-cover"
								/>
							</button>
						{/if}
						{#if p.url}
							<a
								href={p.url}
								target="_blank"
								rel="external noopener noreferrer"
								class="block px-4 py-3 text-sm text-sky-700 hover:underline"
							>
								Original on YouTube ↗
							</a>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{:else if tab === 'photos'}
		{#if photos.length === 0}
			<p class="text-sm text-slate-500">No photos yet.</p>
		{:else}
			<ul class="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
				{#each photos as p (p.id)}
					<li>
						<button class="group block w-full overflow-hidden rounded-xl" onclick={() => open(p)}>
							<img
								src={p.imageUrl}
								alt={p.body || 'Picture from a post'}
								loading="lazy"
								class="aspect-square w-full object-cover transition group-hover:scale-105"
							/>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if tab === 'comments'}
		{#if data.comments.length === 0}
			<p class="text-sm text-slate-500">No comments yet.</p>
		{:else}
			<ul class="mx-auto max-w-xl space-y-3">
				{#each data.comments as c (c.id)}
					<li class="rounded-2xl border border-sky-200 bg-white p-4">
						<p class="text-xs text-slate-500">
							You wrote {c.title}
							{#if c.time}· {day(c.time)}{/if}
						</p>
						<p class="mt-1 whitespace-pre-line text-slate-800">{c.body}</p>
						{#if c.url}
							<a
								href={c.url}
								target="_blank"
								rel="external noopener noreferrer"
								class="mt-1 inline-block text-sm text-sky-700 hover:underline"
							>
								See it on YouTube ↗
							</a>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{:else if tab === 'people'}
		<section class="mx-auto max-w-xl">
			<h2 class="mb-2 text-sm font-semibold text-slate-600">Following</h2>
			{#if data.following.length === 0}
				<p class="text-sm text-slate-500">You are not following anyone yet.</p>
			{:else}
				<ul class="space-y-2">
					{#each data.following as p (p.id)}
						<li class="flex items-center gap-3 rounded-xl border border-sky-200 bg-white p-3">
							{@render avatar(p.title, p.body || p.title, 'size-10 text-sm')}
							<span class="min-w-0 text-sm">
								<span class="block truncate font-semibold">{p.title}</span>
								{#if p.url}
									<a
										href={p.url}
										target="_blank"
										rel="external noopener noreferrer"
										class="text-xs text-sky-700 hover:underline"
									>
										Channel on YouTube ↗
									</a>
								{/if}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			<p class="mt-4 text-xs text-slate-500">
				Followers do not come over: Google does not export who follows you.
			</p>
		</section>
	{:else if tab === 'activity'}
		<div class="grid gap-6 md:grid-cols-2">
			{#each [['Watch history', data.watch], ['Searches', data.search]] as const as [title, list] (title)}
				<section>
					<h2 class="mb-2 text-sm font-semibold text-slate-600">{title}</h2>
					{#if list.length === 0}
						<p class="text-sm text-slate-500">Nothing here yet.</p>
					{:else}
						<ul class="divide-y divide-sky-100 rounded-xl border border-sky-200 bg-white text-sm">
							{#each list as a (a.id)}
								<li class="p-3">
									{#if a.url}
										<a
											href={a.url}
											target="_blank"
											rel="external noopener noreferrer"
											class="text-sky-700 hover:underline"
										>
											{a.title}
										</a>
									{:else}
										{a.title}
									{/if}
									<span class="block text-xs text-slate-400">{day(a.time)}</span>
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			{/each}
		</div>
	{:else if tab === 'apps'}
		<section class="mx-auto max-w-2xl">
			<p class="text-sm text-slate-600">
				Apps you have allowed to receive a copy of your Chirp data. You can end access at any time.
			</p>
			{#if data.grants.length === 0}
				<p class="mt-4 rounded-xl border border-sky-200 bg-white p-4 text-sm text-slate-500">
					No apps connected yet.
				</p>
			{:else}
				<ul class="mt-4 space-y-3">
					{#each data.grants as g (g.id)}
						<li class="rounded-2xl border border-sky-200 bg-white p-4">
							<div class="flex items-start justify-between gap-4">
								<div class="min-w-0">
									<p class="font-semibold">Data Portability Workshop</p>
									<p class="text-sm text-slate-600">
										Can see: {g.groups.map((id) => data.groupLabels[id] ?? id).join(', ')}
									</p>
									<p class="mt-1 text-xs text-slate-500">
										Allowed {day(g.createdAt)} ·
										{g.accessType === 'one-time' ? 'one-time copy' : `until ${day(g.expiresAt)}`}
										{#if g.revokedAt}
											· access ended {day(g.revokedAt)}{/if}
									</p>
								</div>
								{#if !g.revokedAt}
									<form method="POST" action="?/revoke" use:enhance>
										<input type="hidden" name="id" value={g.id} />
										<button
											class="rounded-lg border border-red-200 px-3 py-1 text-sm text-red-700 hover:bg-red-50"
										>
											End access
										</button>
									</form>
								{/if}
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</div>

<!-- what Chirp holds, and how to get rid of it -->
{#if !data.empty}
	<section class="mt-10 rounded-2xl border border-sky-200 bg-white p-5 text-sm">
		<h2 class="font-semibold text-slate-900">Your imported content</h2>
		<p class="mt-1 text-slate-600">
			This content came from Google at your request. Chirp deletes it by itself
			{data.retentionHours} hours after it was imported{data.purgeAt
				? ` (the first of it goes at ${when(data.purgeAt)})`
				: ''}.
		</p>
		<div class="mt-3 flex flex-wrap items-center gap-3">
			<a
				href={resolve('/mock-platform/import')}
				class="rounded-lg border border-sky-300 px-3 py-1.5 text-sky-800 hover:bg-sky-50"
			>
				Import more from Google
			</a>
			{#if !confirmDelete}
				<button
					onclick={() => (confirmDelete = true)}
					class="rounded-lg border border-red-200 px-3 py-1.5 text-red-700 hover:bg-red-50"
				>
					Delete my Chirp content
				</button>
			{:else}
				<form
					method="POST"
					action="?/deleteContent"
					use:enhance={() =>
						async ({ update }) => {
							confirmDelete = false;
							await update();
						}}
					class="flex items-center gap-2"
				>
					<span class="text-slate-700">
						Delete everything you brought over? This cannot be undone.
					</span>
					<button
						class="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700"
					>
						Yes, delete it
					</button>
					<button
						type="button"
						onclick={() => (confirmDelete = false)}
						class="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50"
					>
						Keep it
					</button>
				</form>
			{/if}
		</div>
	</section>
{/if}

<dialog
	bind:this={dialog}
	onclose={() => (viewing = null)}
	class="m-auto max-w-3xl rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/60"
>
	{#if viewing?.imageUrl}
		<img src={viewing.imageUrl} alt={viewing.body || 'Picture from a post'} class="w-full" />
		<div class="flex items-center justify-between gap-4 p-4">
			<p class="text-sm text-slate-700">
				{viewing.body}
				{#if viewing.time}<span class="text-slate-400">· {day(viewing.time)}</span>{/if}
			</p>
			<form method="dialog">
				<button class="rounded-lg border border-slate-200 px-3 py-1 text-sm hover:bg-slate-50">
					Close
				</button>
			</form>
		</div>
	{/if}
</dialog>
