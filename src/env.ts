import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_STEM_SOURCE: {
		public: true,
		static: true,
		description:
			'Where to load audio stems from: "local" or "cdn". Defaults to "local" in dev and "cdn" in production builds.',
		schema: (value) => {
			if (value === undefined || value === '') return undefined;
			if (value === 'local' || value === 'cdn') return value;
			throw new Error(`PUBLIC_STEM_SOURCE must be "local" or "cdn", got "${value}"`);
		}
	}
});
