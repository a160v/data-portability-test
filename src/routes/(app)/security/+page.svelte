<!--
	Meta rejects apps without a way for users to report security issues. Adapt to your organisation.
-->
<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Report a security issue</title></svelte:head>

<article class="prose max-w-3xl">
	<h1>Report a security issue</h1>
	{#if data.contactEmail}
		<p>
			If you found a vulnerability in this app, or think your data was exposed, email
			<a href="mailto:{data.contactEmail}">{data.contactEmail}</a>.
		</p>
	{:else}
		<p>
			No contact address is configured yet. Set <code>CONTACT_EMAIL</code> so users can report issues.
		</p>
	{/if}
	<p>Please include:</p>
	<ul>
		<li>what you found and the steps to reproduce it,</li>
		<li>the time it happened and, if relevant, the address of the page,</li>
		<li>how to reach you.</li>
	</ul>
	<p>
		Please don't access other people's data, and don't disrupt the service while testing. You can
		revoke access and delete received data yourself at any time on the Meta page.
	</p>
</article>
