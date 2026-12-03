import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TsdownPlugin, UserConfig } from 'tsdown';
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

const gitArchiveFormatPlaceholder = /\$Format:([^$]+)\$/g;
const gitLogFieldsByFormat = new Map<string, string>();

function gitLogFieldOfTheCheckedOutCommit(format: string): string {
	let field = gitLogFieldsByFormat.get(format);
	if (field === undefined) {
		field = execFileSync(
			'git',
			['-C', import.meta.dirname, 'log', '-1', `--format=${format}`, 'HEAD'],
			{ encoding: 'utf8' },
		).trimEnd();
		gitLogFieldsByFormat.set(format, field);
	}
	return field;
}

const expandGitArchiveFormatPlaceholdersLeftInACheckoutPlugin: TsdownPlugin = {
	name: 'expand-git-archive-format-placeholders-left-in-a-checkout',
	transform(code: string) {
		if (!code.includes('$Format:')) return null;
		return code.replace(
			gitArchiveFormatPlaceholder,
			(_placeholder: string, format: string) =>
				gitLogFieldOfTheCheckedOutCommit(format),
		);
	},
};

const sharedBundleOptions = {
	plugins: [expandGitArchiveFormatPlaceholdersLeftInACheckoutPlugin],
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
