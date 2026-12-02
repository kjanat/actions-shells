import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const ruby: RuntimeAdapter = {
	name: 'ruby',
	aliases: ['rb'],
	title: 'Ruby',
	command: 'ruby',
	input: { kind: 'file' },
	args: appendScriptPath,
	install: 'ruby/setup-ruby',
};
