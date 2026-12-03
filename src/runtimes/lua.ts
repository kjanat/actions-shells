import { appendScriptPath } from '#runtimes/args';
import type { RuntimeAdapter } from '#types';

export const lua: RuntimeAdapter = {
	name: 'lua',
	title: 'Lua',
	command: 'lua',
	fallbackCommands: ['lua5.4', 'lua5.3', 'luajit'],
	input: { kind: 'file' },
	args: appendScriptPath,
	versionArgs: ['-v'],
	install: 'jdx/mise-action (lua)',
};
