import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Pages run only Mailyr's own scripts (SvelteKit adds a nonce to its inline one) and
			// Plaid Link, can't be framed by another site, and can't post forms elsewhere.
			// Styles, images and fonts are left open on purpose: the message view's sandboxed
			// frame inherits this policy, and mail needs its inline styles and (when the reader
			// allows them) remote images. That frame has its own stricter policy for the rest.
			csp: {
				mode: 'auto',
				directives: {
					'script-src': ['self', 'https://cdn.plaid.com'],
					'frame-src': ['https://cdn.plaid.com'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none']
				}
			},
			// Mail sync talks to IMAP / Gmail; give functions room to work.
			adapter: adapter({ runtime: 'nodejs24.x', maxDuration: 60 })
		})
	]
});
