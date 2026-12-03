import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const r: RuntimeAdapter = {
	name: 'r',
	aliases: ['rscript'],
	title: 'R (Rscript)',
	command: 'Rscript',
	input: { kind: 'file' },
	args: appendScriptPath,
	install: 'r-lib/actions/setup-r',
};
