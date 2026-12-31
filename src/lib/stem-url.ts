import { dev } from '$app/env';
import { PUBLIC_STEM_SOURCE } from '$app/env/public';
import trackUrls from './track-urls.json';

const cdnUrls: Record<string, string> = trackUrls;

export type StemSource = 'local' | 'cdn';

export const stemSource: StemSource = PUBLIC_STEM_SOURCE ?? (dev ? 'local' : 'cdn');

/**
 * Resolves a canonical stem path (e.g. `/tracks/.../foo.wav`) to either its local
 * static path or its Hack Club CDN URL, depending on the active environment.
 */
export function resolveStemUrl(path: string): string {
	if (stemSource === 'local') {
		return path;
	}

	const url = cdnUrls[path];
	if (!url) {
		throw new Error(
			`Missing CDN URL for stem "${path}". Run "npm run stems:sync" to upload and update src/lib/track-urls.json.`
		);
	}
	return url;
}
