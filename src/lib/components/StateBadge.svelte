<script lang="ts">
	let { state }: { state: string } = $props();

	const styles: Record<string, string> = {
		in_progress: 'bg-amber-100 text-amber-800',
		complete: 'bg-emerald-100 text-emerald-800',
		failed: 'bg-red-100 text-red-800',
		cancelled: 'bg-slate-200 text-slate-700'
	};
</script>

<span
	class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium {styles[
		state
	] ?? 'bg-slate-100'}"
>
	{#if state === 'in_progress'}<span class="size-1.5 animate-pulse rounded-full bg-amber-500"
		></span>{/if}
	{state.replace('_', ' ')}
</span>
