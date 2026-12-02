import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const php: RuntimeAdapter = {
	name: 'php',
	title: 'PHP',
	command: 'php',
	input: { kind: 'file' },
	args: appendScriptPath,
	install: 'shivammathur/setup-php',
};
