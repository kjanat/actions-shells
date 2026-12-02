import type { RuntimeAdapter } from '#types';

export const kotlin: RuntimeAdapter = {
	name: 'kotlin',
	aliases: ['kt', 'kts'],
	title: 'Kotlin script',
	command: 'kotlinc',
	input: { kind: 'file', extension: '.main.kts' },
	args: (path, userArgs) => ['-script', ...userArgs, path],
	versionArgs: ['-version'],
	install: 'jdx/mise-action (java + kotlin)',
	notes: 'Uses `.main.kts`, so `@file:DependsOn` and `@file:Repository` work.',
};
