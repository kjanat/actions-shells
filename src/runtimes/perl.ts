import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const perl: RuntimeAdapter = {
	name: 'perl',
	aliases: ['pl'],
	title: 'Perl',
	command: 'perl',
	input: { kind: 'file' },
	args: appendScriptPath,
	install: 'shogo82148/actions-setup-perl',
};
