import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const msys2: RuntimeAdapter = {
	name: 'msys2',
	title: 'MSYS2',
	command: 'msys2',
	platforms: ['win32'],
	input: { kind: 'file' },
	args: appendScriptPath,
	versionArgs: ['-c', '/usr/bin/bash --version'],
	install: 'msys2/setup-msys2',
	notes:
		"Uses the setup action's shell helper and preserves its MSYSTEM, login environment, and exit status.",
};
