<!--
	Draft written from what this code actually does (storage, retention, controls). Have it
	reviewed, and adapt the operator details, before submitting the app to Meta.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Privacy</title></svelte:head>

<article class="prose max-w-3xl">
	<h1>Privacy policy</h1>
	<p>
		This app receives data you choose to move from a platform (such as Facebook or Instagram) so you
		can look at it and take it elsewhere. It has no accounts, no advertising and no analytics.
	</p>

	<h2>What it receives, and why</h2>
	<p>
		When you start a transfer in Meta's "Export Your Information" tool and pick this app, Meta asks
		you to allow this app to receive certain kinds of data (photos and videos, posts, archive files,
		events). You can untick any of them. This app then receives only what you allowed, when you
		submit the transfer on Meta's side. The legal basis is your consent, given on that screen. This
		app is not told who you are on Meta.
	</p>

	<h2>What it stores</h2>
	<ul>
		<li>The data you received (files on the server's disk, details in a database).</li>
		<li>
			An anonymous session cookie (<code>dp_session</code>, up to 30 days, strictly necessary) that
			ties your received data to your browser. There is no login.
		</li>
		<li>Hashes of the access and refresh tokens Meta uses, never the tokens themselves.</li>
		<li>
			A log of the technical calls Meta made to this app (time, address, status), shown to you in
			the HTTP inspector.
		</li>
	</ul>
	<p>Nothing is shared with third parties or used to profile you.</p>

	<h2>How long</h2>
	<p>
		Received data is deleted automatically after <strong>{data.retentionHours} hours</strong>. You
		can delete it sooner at any time.
	</p>

	<h2>Your rights</h2>
	<ul>
		<li>
			<strong>Access and portability:</strong> everything received is shown on the
			<a href={resolve('/(app)/providers/meta')}>Meta page</a>, and files can be downloaded.
		</li>
		<li>
			<strong>Withdraw consent:</strong> "Revoke" on the Meta page. Meta is told with an error code and
			must stop sending.
		</li>
		<li>
			<strong>Erasure:</strong> "Delete received data" on the Meta page, or "Delete everything" on
			the <a href={resolve('/(app)/grants')}>Grants page</a>.
		</li>
		<li>
			<strong>Complaints:</strong> you may complain to your national data protection authority.
		</li>
	</ul>
	<p>
		Because there are no accounts, this app can only find your data through your browser session,
		which is why these controls are self-service. For anything else, contact
		{#if data.contactEmail}<a href="mailto:{data.contactEmail}">{data.contactEmail}</a>{:else}the
			operator of this app{/if}.
	</p>

	<p class="text-sm text-slate-500">
		Data held by Meta before it reaches this app is covered by Meta's own privacy policy.
	</p>
</article>
