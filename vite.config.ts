import fs from 'node:fs';
import path from 'node:path';
import adapter from '@sveltejs/adapter-auto';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

/**
 * Mirrors `static/` into `.svelte-kit/static-cdn/` without `tracks/` so production
 * builds (which load stems from Hack Club CDN) stay small enough for Vercel.
 */
function prepareCdnAssetsDir(root: string): string {
	const staticDir = path.resolve(root, 'static');
	const targetDir = path.resolve(root, '.svelte-kit/static-cdn');

	fs.rmSync(targetDir, { recursive: true, force: true });
	fs.mkdirSync(targetDir, { recursive: true });

	if (fs.existsSync(staticDir)) {
		for (const entry of fs.readdirSync(staticDir)) {
			if (entry === 'tracks') continue;
			fs.cpSync(path.join(staticDir, entry), path.join(targetDir, entry), { recursive: true });
		}
	}

	return '.svelte-kit/static-cdn';
}

export default defineConfig(({ command, mode }) => {
	const root = process.cwd();
	const env = loadEnv(mode, root, '');
	const stemSource = env.PUBLIC_STEM_SOURCE || (command === 'build' ? 'cdn' : 'local');
	const assetsDir = stemSource === 'cdn' ? prepareCdnAssetsDir(root) : 'static';

	return {
		plugins: [
			sveltekit({
				files: {
					assets: assetsDir
				},

				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},

				// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
				// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
				// See https://svelte.dev/docs/kit/adapters for more information about adapters.
				adapter: adapter()
			})
		]
	};
});
