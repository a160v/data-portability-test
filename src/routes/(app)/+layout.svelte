<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const nav = [
		['/(app)', '/', 'Overview'],
		['/(app)/providers/meta', '/providers/meta', 'Meta inbox'],
		['/(app)/grants', '/grants', 'Grants'],
		['/(app)/exports', '/exports', 'Exports'],
		['/(app)/inspector', '/inspector', 'HTTP inspector']
	] as const;
	const active = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

<div class="min-h-screen bg-slate-50 text-slate-900">
	<header class="border-b border-slate-200 bg-white">
		<div class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
			<a href={resolve('/(app)')} class="font-semibold tracking-tight">
				🇪🇺 Data Portability Workshop
			</a>
			<nav class="flex flex-wrap gap-1 text-sm">
				{#each nav as [route, href, label] (href)}
					<a
						href={resolve(route)}
						class="rounded-md px-2.5 py-1 {active(href)
							? 'bg-indigo-50 font-medium text-indigo-700'
							: 'text-slate-600 hover:bg-slate-100'}"
					>
						{label}
					</a>
				{/each}
				<a
					href={resolve('/mock-platform')}
					class="rounded-md px-2.5 py-1 text-sky-700 hover:bg-sky-50"
				>
					Chirp platform ↗
				</a>
			</nav>
		</div>
	</header>
	<main class="mx-auto max-w-5xl px-4 py-8">
		{@render children()}
	</main>
	<footer class="mx-auto max-w-5xl px-4 pb-8 text-xs text-slate-500">
		<a href={resolve('/(app)/privacy')} class="hover:underline">Privacy</a>
		·
		<a href={resolve('/(app)/security')} class="hover:underline">Report a security issue</a>
	</footer>
</div>
