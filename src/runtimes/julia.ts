import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const julia: RuntimeAdapter = {
	name: 'julia',
	aliases: ['jl'],
	title: 'Julia',
	command: 'julia',
	input: { kind: 'file' },
	args: appendScriptPath,
	install: 'julia-actions/setup-julia',
};
