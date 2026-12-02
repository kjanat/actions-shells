import type { RuntimeAdapter } from '#types';

export const bun: RuntimeAdapter = {
	name: 'bun',
	title: 'Bun',
	command: 'bun',
	input: { kind: 'file', extension: '.ts' },
	args: (path, userArgs) => ['run', ...userArgs, path],
	install: 'oven-sh/setup-bun',
	notes:
		"Script is copied to a sibling .ts file so Bun's loader picks TypeScript.",
};
