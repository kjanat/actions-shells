import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const node: RuntimeAdapter = {
	name: 'node',
	aliases: ['js', 'javascript'],
	title: 'Node.js',
	command: 'node',
	input: { kind: 'file' },
	args: appendScriptPath,
	install: 'actions/setup-node',
	notes:
		'Extensionless files are treated as CommonJS. Use `deno` or `bun` for TypeScript.',
};
