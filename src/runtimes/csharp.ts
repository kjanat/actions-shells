import type { RuntimeAdapter } from '#types';

export const csharp: RuntimeAdapter = {
	name: 'csharp',
	aliases: ['cs'],
	title: 'C# (dotnet run file-based app)',
	command: 'dotnet',
	input: { kind: 'file', extension: '.cs' },
	args: (path, userArgs) => [
		'run',
		'--disable-build-servers',
		...userArgs,
		path,
	],
	install: 'actions/setup-dotnet (10.x or newer)',
	notes:
		'Top-level statements and `#:package` directives are supported by .NET 10+.',
};
