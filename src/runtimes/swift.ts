import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const swift: RuntimeAdapter = {
	name: 'swift',
	title: 'Swift',
	command: 'swift',
	input: { kind: 'file', extension: '.swift' },
	args: appendScriptPath,
	install: 'Swift on a macOS runner, or jdx/mise-action (swift)',
	notes: 'Swift accepts top-level code without a `main` function.',
};
