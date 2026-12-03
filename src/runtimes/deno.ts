import type { RuntimeAdapter } from '#types';

export const deno: RuntimeAdapter = {
	name: 'deno',
	title: 'Deno',
	command: 'deno',
	input: { kind: 'file' },
	args: (path, userArgs) => [
		'run',
		'--allow-all',
		'--ext=ts',
		...userArgs,
		path,
	],
	install: 'denoland/setup-deno',
	notes:
		'Runs with --allow-all by default. Pass narrower --allow-* flags before {0} to override.',
};
