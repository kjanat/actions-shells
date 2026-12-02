import type { RuntimeAdapter } from '#types';

export const fsharp: RuntimeAdapter = {
	name: 'fsharp',
	aliases: ['fs'],
	title: 'F# script (dotnet fsi)',
	command: 'dotnet',
	input: { kind: 'file', extension: '.fsx' },
	args: (path, userArgs) => ['fsi', ...userArgs, path],
	install: 'actions/setup-dotnet',
};
