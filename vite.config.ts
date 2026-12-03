import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	// Mismo puerto que tiene en el droplet. strictPort: si está ocupado, falla en vez de
	// brincar a otro puerto en silencio.
	server: { port: 5100, strictPort: true },
	preview: { port: 5100, strictPort: true },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Runes en todo el proyecto, salvo librerías. Se puede quitar en Svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		})
	]
});
