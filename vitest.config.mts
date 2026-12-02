import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		{
			name: 'load-powershell-scripts-as-text',
			enforce: 'pre',
			load: (
				id,
			) => (id.endsWith('.ps1')
				? `export default ${JSON.stringify(readFileSync(id, 'utf8'))};`
				: undefined),
		},
	],
	test: {
		include: ['test/**/*.test.ts'],
		testTimeout: 120_000,
		hookTimeout: 120_000,
	},
});
