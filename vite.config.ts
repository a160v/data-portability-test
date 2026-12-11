import { svelteDevtools } from '@sveltejs/vite-devtools-svelte';
import { enhancedImages } from '@sveltejs/enhanced-img';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		svelteDevtools(),
		enhancedImages(),
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
				experimental: { async: true }
			},

			// adapter-node: the app runs a long-lived poller and stores archives on disk.
			adapter: adapter(),
			experimental: { remoteFunctions: true },

			// Kit's origin check can't exempt individual routes, and Meta's servers call our token
			// endpoint with a form POST and no Origin header. So Kit's check is off and an
			// equivalent one runs in hooks.server.ts with the machine routes carved out.
			csrf: { trustedOrigins: ['*'] }
		})
	],
	devtools: { apply: 'serve', clientAuth: true }
});
