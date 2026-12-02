import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { UserConfig } from 'tsdown';
import { defineConfig } from 'tsdown';
import { parseDocument } from 'yaml';

const actionRuntime = parseDocument(
	readFileSync(path.join(import.meta.dirname, 'action.yml'), 'utf8'),
).getIn(['runs', 'using']);
if (typeof actionRuntime !== 'string' || !/^node\d+$/.test(actionRuntime)) {
	throw new Error(
		`action.yml runs.using must name a Node.js runtime, got ${
			String(actionRuntime)
		}`,
	);
}

const sharedBundleOptions = {
	target: actionRuntime,
	deps: { onlyBundle: false },
	loader: { '.ps1': 'text' },
	minify: true,
} satisfies UserConfig;

export default defineConfig([
	{
		...sharedBundleOptions,
		name: 'npm package',
		clean: true,
		entry: {
			index: './src/index.ts',
			cli: './src/cli.ts',
			setup: './src/setup.ts',
		},
		outDir: 'dist',
		dts: { generator: 'tsrs', tsrs: { runExternalCode: true } },
		exports: {
			enabled: true,
			bin: {
				'actions-shell': './src/cli.ts',
				'actions-shells': './src/cli.ts',
				'setup-actions-shells': './src/setup.ts',
			},
			packageJson: true,
		},
	},
	{
		...sharedBundleOptions,
		name: 'GitHub Action',
		entry: { action: 'src/cli.ts' },
		outDir: import.meta.dirname,
		clean: false,
		dts: false,
		outputOptions: { codeSplitting: false },
	},
]);
