<script lang="ts">
	import type { SetupInfo } from '#lib/meta/types.js';

	let { setup }: { setup: SetupInfo } = $props();

	const formValues = $derived([
		['OAuth URL', setup.oauthUrl],
		['Access Token URL', setup.tokenUrl],
		['Access Token Revocation URL (optional)', setup.revokeUrl],
		['Client ID', setup.clientId || '(set META_OAUTH_CLIENT_ID)'],
		[
			'Client Secret',
			setup.clientSecretSet
				? '(set in the environment, never shown)'
				: '(set META_OAUTH_CLIENT_SECRET)'
		],
		['API Scopes', setup.scopes.join(' ')],
		['Universal Adapter endpoint', setup.adapterEndpoint]
	] as const);

	const automatic = $derived([
		{
			ok: setup.reachableByMeta,
			text: 'Served over public HTTPS',
			hint: `Meta's servers call this app directly. Now: ${setup.baseUrl}. Set PUBLIC_BASE_URL when deployed.`
		},
		{
			ok: Boolean(setup.clientId && setup.clientSecretSet),
			text: 'OAuth client id and secret configured',
			hint: 'META_OAUTH_CLIENT_ID and META_OAUTH_CLIENT_SECRET. Enter the same values in Meta’s OAuth Configuration form.'
		},
		{
			ok: setup.redirectUriCount > 0,
			text: `Redirect URLs from Meta registered (${setup.redirectUriCount})`,
			hint: 'META_REDIRECT_URIS: copy the list shown in the developer portal during app setup. Anything else is refused.'
		},
		{
			ok: Boolean(setup.appId),
			text: 'Data Transfer App id recorded',
			hint: 'META_APP_ID, needed for the release request.'
		},
		{
			ok: Boolean(setup.serviceId),
			text: 'Destination service id chosen',
			hint: 'META_SERVICE_ID: the import_service value in deep links.'
		},
		{
			ok: Boolean(setup.contactEmail),
			text: 'Contact address shown on the privacy and security pages',
			hint: 'CONTACT_EMAIL. Meta rejects apps without a public privacy policy and a way to report security issues.'
		}
	]);

	const manual = [
		[
			'Register in the DTI Trust Registry',
			'https://dt-reg.org/',
			'Level 1 for photos, videos, posts and events; Level 2 for the full archive (files).'
		],
		[
			'Verify your business in Meta Business Manager',
			'https://www.facebook.com/business/help/2058515294227817',
			'Add your developer account with the "Apps and integrations" permission.'
		],
		[
			'Create the Data Transfer App',
			'https://developers.facebook.com/apps/create',
			'Use case: "Allow users to transfer their data to other apps".'
		],
		[
			'Submit the pre-approval form',
			'https://developers.facebook.com/apps',
			'Paste the DTI Trust Registry URL, choose data types, describe security standards.'
		],
		[
			'Fill in the OAuth Configuration and Data import adapters',
			'https://developers.facebook.com/documentation/data-portability/onboarding-guide',
			'Use the values above; choose the Universal Adapter and give it the adapter endpoint.'
		],
		[
			'Run Meta’s self-serve OAuth tests, then end-to-end tests with your Meta engineer',
			'https://developers.facebook.com/documentation/data-portability/self-serve-testing',
			'Also check that failure rates stay under about 1%.'
		],
		[
			'Ask Meta to activate the destination',
			'mailto:dataportability@meta.com',
			'Send the App ID, the display name and a launch contact.'
		]
	] as const;
</script>

<div class="space-y-6">
	<div>
		<h3 class="text-sm font-semibold">Values for Meta's OAuth Configuration form</h3>
		<dl class="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
			{#each formValues as [label, value] (label)}
				<div class="grid gap-1 px-3 py-2 sm:grid-cols-[16rem_1fr]">
					<dt class="text-slate-500">{label}</dt>
					<dd><code class="break-all">{value}</code></dd>
				</div>
			{/each}
		</dl>
	</div>

	<div>
		<h3 class="text-sm font-semibold">This app's side</h3>
		<ul class="mt-2 space-y-2 text-sm">
			{#each automatic as c (c.text)}
				<li class="flex gap-2">
					<span class={c.ok ? 'text-emerald-600' : 'text-amber-600'} aria-hidden="true">
						{c.ok ? '✓' : '○'}
					</span>
					<span>
						<span class="font-medium">{c.text}</span>
						{#if !c.ok}<span class="block text-xs text-slate-500">{c.hint}</span>{/if}
					</span>
				</li>
			{/each}
			<li class="flex gap-2">
				<span class="text-slate-400" aria-hidden="true">·</span>
				<span>
					Public pages Meta reviews:
					<a href={setup.privacyUrl} class="text-indigo-700 hover:underline" rel="external">
						privacy policy
					</a>
					and
					<a href={setup.securityUrl} class="text-indigo-700 hover:underline" rel="external">
						security reporting
					</a>.
					<span class="block text-xs text-slate-500">
						They describe what this app really does; read and adapt them to your organisation before
						submitting.
					</span>
				</span>
			</li>
		</ul>
	</div>

	<div>
		<h3 class="text-sm font-semibold">Steps only you can do (Meta side)</h3>
		<ol class="mt-2 space-y-2 text-sm">
			{#each manual as [title, href, note], i (title)}
				<li class="flex gap-2">
					<span class="w-5 text-right text-slate-400">{i + 1}.</span>
					<span>
						<a
							{href}
							target="_blank"
							rel="external noopener"
							class="font-medium text-indigo-700 hover:underline"
						>
							{title} ↗
						</a>
						<span class="block text-xs text-slate-500">{note}</span>
					</span>
				</li>
			{/each}
		</ol>
	</div>

	<p class="rounded-lg bg-slate-100 p-3 text-xs text-slate-600">
		Deploying behind adapter-node? Set <code>BODY_SIZE_LIMIT</code> (for example <code>250M</code>):
		the default 512 KB rejects Meta's photo and video uploads before this app sees them. See
		<code>docs/META.md</code>.
	</p>
</div>
