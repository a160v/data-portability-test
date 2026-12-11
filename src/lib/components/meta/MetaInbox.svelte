<script lang="ts">
	import { enhance } from '$app/forms';
	import { eventView, fmtBytes, postView } from '#lib/meta/view.js';
	import type { MetaGrantSummary } from '#lib/server/meta/oauth.js';
	import type { MetaItem } from '#lib/server/meta/store.js';

	type Vertical = MetaItem['vertical'];
	let {
		verticals,
		grants,
		items,
		summary,
		usedBytes,
		quotaBytes,
		retentionHours
	}: {
		verticals: { id: Vertical; label: string; what: string }[];
		grants: MetaGrantSummary[];
		items: MetaItem[];
		summary: { vertical: Vertical; count: number; bytes: number }[];
		usedBytes: number;
		quotaBytes: number;
		retentionHours: number;
	} = $props();

	const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString() : '–');
	const by = (v: Vertical) => items.filter((i) => i.vertical === v);
	const stat = (v: Vertical) => summary.find((s) => s.vertical === v);
	const status = (g: MetaGrantSummary) =>
		g.revokedAt ? 'revoked' : g.expiresAt < Date.now() ? 'expired' : 'active';
	const scopeLabel = (scope: string) => scope.replace(/\.write$/, '').replace('_', ' ');
</script>

{#if grants.length}
	<div class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
		<table class="w-full text-left text-sm">
			<thead class="bg-slate-50 text-xs text-slate-500 uppercase">
				<tr>
					<th class="px-3 py-2">Sender</th>
					<th class="px-3 py-2">Allowed</th>
					<th class="px-3 py-2">Approved</th>
					<th class="px-3 py-2">Last used</th>
					<th class="px-3 py-2">Items</th>
					<th class="px-3 py-2">Status</th>
					<th class="px-3 py-2"></th>
				</tr>
			</thead>
			<tbody class="divide-y divide-slate-100">
				{#each grants as g (g.id)}
					<tr>
						<td class="px-3 py-2 font-medium">{g.clientLabel}</td>
						<td class="px-3 py-2">
							{#each g.scopes as s (s)}
								<span class="mr-1 rounded bg-indigo-50 px-1.5 text-xs text-indigo-700">
									{scopeLabel(s)}
								</span>
							{/each}
						</td>
						<td class="px-3 py-2 text-slate-600">{when(g.createdAt)}</td>
						<td class="px-3 py-2 text-slate-600">{when(g.lastUsedAt)}</td>
						<td class="px-3 py-2">{g.items}</td>
						<td class="px-3 py-2">
							<span
								class="rounded-full px-2 py-0.5 text-xs {status(g) === 'active'
									? 'bg-emerald-100 text-emerald-800'
									: 'bg-slate-100 text-slate-600'}"
							>
								{status(g)}
							</span>
						</td>
						<td class="px-3 py-2 text-right">
							{#if status(g) === 'active'}
								<form method="POST" action="?/revoke" use:enhance>
									<input type="hidden" name="id" value={g.id} />
									<button class="text-xs text-red-700 hover:underline">Revoke</button>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">
		Nothing has been approved yet. Start a transfer in Meta (or run the simulator) and the approval
		shows up here.
	</p>
{/if}

{#if items.length}
	<div class="mt-6 grid gap-3 sm:grid-cols-4">
		{#each verticals as v (v.id)}
			<div class="rounded-xl border border-slate-200 bg-white p-3">
				<p class="text-xs text-slate-500">{v.label}</p>
				<p class="text-2xl font-semibold">{stat(v.id)?.count ?? 0}</p>
				<p class="text-xs text-slate-500">{fmtBytes(stat(v.id)?.bytes ?? 0)}</p>
			</div>
		{/each}
	</div>

	{#if by('media').length}
		<h3 class="mt-6 text-sm font-semibold">Photos &amp; videos</h3>
		<div class="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-5">
			{#each by('media') as i (i.id)}
				<figure class="overflow-hidden rounded-lg border border-slate-200 bg-white">
					{#if i.isImage}
						<img
							src="/meta/inbox/{i.id}/file"
							alt={i.name}
							loading="lazy"
							class="aspect-square w-full object-cover"
						/>
					{:else}
						<div
							class="flex aspect-square items-center justify-center bg-slate-100 text-xs text-slate-500"
						>
							{i.type}
						</div>
					{/if}
					<figcaption class="truncate px-2 py-1 text-xs text-slate-600" title={i.name}>
						{i.name}
					</figcaption>
				</figure>
			{/each}
		</div>
	{/if}

	{#if by('social-posts').length}
		<h3 class="mt-6 text-sm font-semibold">Posts</h3>
		<ul class="mt-2 space-y-2">
			{#each by('social-posts') as i (i.id)}
				{@const p = postView(i.meta)}
				<li class="rounded-lg border border-slate-200 bg-white p-3 text-sm">
					{#if p.title}<p class="font-medium">{p.title}</p>{/if}
					<p class="whitespace-pre-wrap text-slate-700">{p.content}</p>
					<p class="mt-1 text-xs text-slate-500">
						{[
							p.actor,
							p.published ? when(p.published) : '',
							p.kind.toLowerCase(),
							p.place,
							p.attachments ? `${p.attachments} attachment${p.attachments === 1 ? '' : 's'}` : ''
						]
							.filter(Boolean)
							.join(' · ')}
					</p>
				</li>
			{/each}
		</ul>
	{/if}

	{#if by('blobs').length}
		<h3 class="mt-6 text-sm font-semibold">Archive files</h3>
		<ul class="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
			{#each by('blobs') as i (i.id)}
				<li class="flex items-center justify-between gap-3 px-3 py-2">
					<span class="truncate">
						<span class="text-slate-400">{i.type === 'Folder' ? '📁' : '📄'}</span>
						{i.name}
					</span>
					<span class="flex shrink-0 items-center gap-3 text-xs text-slate-500">
						{#if i.hasFile}
							{fmtBytes(i.bytes)}
							<a
								href="/meta/inbox/{i.id}/file?download=1"
								rel="external"
								class="text-indigo-700 hover:underline"
							>
								download
							</a>
						{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}

	{#if by('calendar').length}
		<h3 class="mt-6 text-sm font-semibold">Events</h3>
		<ul class="mt-2 space-y-2">
			{#each by('calendar') as i (i.id)}
				{@const e = eventView(i.meta)}
				<li class="rounded-lg border border-slate-200 bg-white p-3 text-sm">
					<p class="font-medium">
						{i.name} <span class="text-xs font-normal text-slate-500">{e.kind}</span>
					</p>
					<p class="text-xs text-slate-500">
						{[
							[e.start ? when(e.start) : '', e.end ? when(e.end) : ''].filter(Boolean).join(' – '),
							e.location
						]
							.filter(Boolean)
							.join(' · ')}
					</p>
					{#if e.notes}<p class="mt-1 text-slate-700">{e.notes}</p>{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<div class="mt-6 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
		<p>
			{fmtBytes(usedBytes)} of {fmtBytes(quotaBytes)} used. Received data is deleted automatically after
			{retentionHours} hours.
		</p>
		<form method="POST" action="?/deleteData" use:enhance>
			<button
				class="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50"
			>
				Delete received data
			</button>
		</form>
	</div>
{/if}
