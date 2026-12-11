<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Tab = 'posts' | 'photos' | 'comments' | 'messages' | 'people' | 'activity' | 'apps';
	let tab = $state<Tab>('posts');

	const photos = $derived(data.posts.filter((p) => p.imageUrl));
	const tabs = $derived<{ id: Tab; label: string; count?: number }[]>([
		{ id: 'posts', label: 'Posts', count: data.posts.length },
		{ id: 'photos', label: 'Photos', count: photos.length },
		{ id: 'comments', label: 'Comments', count: data.comments.length },
		{ id: 'messages', label: 'Messages', count: data.conversations.length },
		{ id: 'people', label: 'People' },
		{ id: 'activity', label: 'Activity' },
		{ id: 'apps', label: 'Connected apps', count: data.grants.filter((g) => !g.revokedAt).length }
	]);

	let convo = $state(0);
	const thread = $derived(data.conversations[convo]);

	let dialog = $state<HTMLDialogElement>();
	let viewing = $state<(typeof data.posts)[number] | null>(null);
	function open(post: (typeof data.posts)[number]) {
		viewing = post;
		dialog?.showModal();
	}

	// Fixed locale + UTC so the server render and the browser agree.
	const day = (t: string | number) =>
		new Date(t).toLocaleDateString('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		});
	const clock = (t: string) =>
		new Date(t).toLocaleString('en-GB', {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'UTC'
		});
	const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
	// First letter of the first and last word: "Bram de Vries" -> "BV".
	const initials = (name: string) => {
		const words = name.split(' ').filter(Boolean);
		return (
			(words[0]?.[0] ?? '') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')
		).toUpperCase();
	};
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

<!-- profile header -->
<section class="flex flex-wrap items-center gap-5 rounded-2xl border border-sky-200 bg-white p-6">
	{@render avatar(data.profile.name, data.profile.handle, 'size-20 text-2xl')}
	<div class="min-w-0 flex-1">
		<h1 class="text-2xl font-bold text-slate-900">{data.profile.name}</h1>
		<p class="text-sm text-slate-500">
			{data.profile.handle} · joined {day(data.profile.joined)} · Belgium
		</p>
		<p class="mt-2 text-slate-700">{data.profile.bio}</p>
	</div>
	<dl class="flex gap-6 text-center text-sm">
		<div>
			<dt class="text-slate-500">Posts</dt>
			<dd class="text-lg font-semibold">{data.posts.length}</dd>
		</div>
		<div>
			<dt class="text-slate-500">Followers</dt>
			<dd class="text-lg font-semibold">{data.followers.length}</dd>
		</div>
		<div>
			<dt class="text-slate-500">Following</dt>
			<dd class="text-lg font-semibold">{data.following.length}</dd>
		</div>
	</dl>
</section>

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
			onclick={() => (tab = t.id)}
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
	{#if tab === 'posts'}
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
					<p class="px-4 pb-3 text-slate-800">{p.text}</p>
					{#if p.imageUrl}
						<button class="block w-full" onclick={() => open(p)} aria-label="View picture larger">
							<img
								src={p.imageUrl}
								alt={p.text}
								loading="lazy"
								class="aspect-[4/3] w-full object-cover"
							/>
						</button>
					{/if}
					<p class="px-4 py-3 text-sm text-slate-500">♥ {p.likes}</p>
				</li>
			{/each}
		</ul>
	{:else if tab === 'photos'}
		<ul class="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
			{#each photos as p (p.id)}
				<li>
					<button class="group block w-full overflow-hidden rounded-xl" onclick={() => open(p)}>
						<img
							src={p.imageUrl}
							alt={p.text}
							loading="lazy"
							class="aspect-square w-full object-cover transition group-hover:scale-105"
						/>
					</button>
				</li>
			{/each}
		</ul>
	{:else if tab === 'comments'}
		<ul class="mx-auto max-w-xl space-y-3">
			{#each data.comments as c (c.id)}
				<li class="rounded-2xl border border-sky-200 bg-white p-4">
					<p class="text-xs text-slate-500">
						On <strong>{c.onName}</strong>'s post about {c.onSnippet} · {day(c.time)}
					</p>
					<p class="mt-1 text-slate-800">{c.text}</p>
				</li>
			{/each}
		</ul>
	{:else if tab === 'messages'}
		<div class="grid gap-4 md:grid-cols-[16rem_1fr]">
			<ul class="space-y-1">
				{#each data.conversations as c, i (c.with.handle)}
					<li>
						<button
							onclick={() => (convo = i)}
							class="flex w-full items-center gap-3 rounded-xl p-2 text-left {convo === i
								? 'bg-sky-100'
								: 'hover:bg-sky-100/60'}"
						>
							{@render avatar(c.with.name, c.with.handle, 'size-10 text-sm')}
							<span class="min-w-0">
								<span class="block truncate text-sm font-semibold">{c.with.name}</span>
								<span class="block truncate text-xs text-slate-500">{c.messages.at(-1)?.text}</span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
			<section class="rounded-2xl border border-sky-200 bg-white p-4">
				<h2 class="border-b border-sky-100 pb-2 text-sm font-semibold">
					{thread.with.name} <span class="font-normal text-slate-500">{thread.with.handle}</span>
				</h2>
				<ul class="mt-3 space-y-3">
					{#each thread.messages as m, i (i)}
						<li class="flex flex-col {m.from === 'me' ? 'items-end' : 'items-start'}">
							<span
								class="max-w-[80%] rounded-2xl px-3 py-2 text-sm {m.from === 'me'
									? 'bg-sky-600 text-white'
									: 'bg-slate-100 text-slate-800'}"
							>
								{m.text}
							</span>
							<span class="mt-0.5 text-xs text-slate-400">{clock(m.time)}</span>
						</li>
					{/each}
				</ul>
			</section>
		</div>
	{:else if tab === 'people'}
		<div class="grid gap-6 md:grid-cols-2">
			{#each [['Followers', data.followers], ['Following', data.following]] as const as [title, list] (title)}
				<section>
					<h2 class="mb-2 text-sm font-semibold text-slate-600">{title}</h2>
					<ul class="space-y-2">
						{#each list as p (p.handle)}
							<li class="flex items-center gap-3 rounded-xl border border-sky-200 bg-white p-3">
								{@render avatar(p.name, p.handle, 'size-10 text-sm')}
								<span class="text-sm">
									<span class="block font-semibold">{p.name}</span>
									<span class="text-xs text-slate-500">{p.handle} · since {day(p.since)}</span>
								</span>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</div>
	{:else if tab === 'activity'}
		<div class="grid gap-6 md:grid-cols-3">
			{#each [['Watch history', data.activity.watch], ['Searches', data.activity.search], ['Ads you clicked', data.activity.ads]] as const as [title, list] (title)}
				<section>
					<h2 class="mb-2 text-sm font-semibold text-slate-600">{title}</h2>
					<ul class="divide-y divide-sky-100 rounded-xl border border-sky-200 bg-white text-sm">
						{#each list as a, i (i)}
							<li class="p-3">
								{a.title}
								<span class="block text-xs text-slate-400">{day(a.time)}</span>
							</li>
						{/each}
					</ul>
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

<dialog
	bind:this={dialog}
	onclose={() => (viewing = null)}
	class="m-auto max-w-3xl rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/60"
>
	{#if viewing?.imageUrl}
		<img src={viewing.imageUrl} alt={viewing.text} class="w-full" />
		<div class="flex items-center justify-between gap-4 p-4">
			<p class="text-sm text-slate-700">
				{viewing.text} <span class="text-slate-400">· {day(viewing.time)}</span>
			</p>
			<form method="dialog">
				<button class="rounded-lg border border-slate-200 px-3 py-1 text-sm hover:bg-slate-50">
					Close
				</button>
			</form>
		</div>
	{/if}
</dialog>
