<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const onDevView = $derived(page.url.pathname === '/mock-platform/developers');
	// The toggle only makes sense on the two views of the profile, not on the consent screen.
	const showToggle = $derived(onDevView || page.url.pathname === '/mock-platform');
	const onImport = $derived(page.url.pathname.startsWith('/mock-platform/import'));
	const onConsent = $derived(page.url.pathname.startsWith('/mock-platform/oauth'));
</script>

<!-- Deliberately different branding: this is "another company's" website. -->
<div class="min-h-screen bg-sky-50">
	<header class="border-b border-sky-200 bg-white">
		<div class="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
			<a href={resolve('/mock-platform')} class="text-lg font-bold text-sky-700">🐦 Chirp</a>
			<div class="flex items-center gap-3">
				<span class="hidden rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800 sm:inline">
					mock platform · part of the workshop app
				</span>
				{#if !onImport && !onConsent}
					<a
						href={resolve('/mock-platform/import')}
						class="rounded-lg bg-sky-600 px-3 py-1 text-sm font-medium text-white hover:bg-sky-700"
					>
						Import from Google
					</a>
				{/if}
				{#if showToggle}
					<a
						href={onDevView ? resolve('/mock-platform') : resolve('/mock-platform/developers')}
						class="rounded-lg border border-sky-300 px-3 py-1 text-sm text-sky-800 hover:bg-sky-50"
					>
						{onDevView ? '← Back to Chirp' : '</> Developer view'}
					</a>
				{/if}
			</div>
		</div>
	</header>
	<main class="mx-auto max-w-4xl px-4 py-10">
		{@render children()}
	</main>
	<footer class="pb-8 text-center text-xs text-slate-500">
		<a href={resolve('/(app)')} class="underline">← back to the workshop app</a>
	</footer>
</div>
