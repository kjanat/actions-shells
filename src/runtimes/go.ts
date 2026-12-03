import type { RuntimeAdapter } from '#types';

export const go: RuntimeAdapter = {
	name: 'go',
	aliases: ['golang'],
	title: 'Go',
	command: 'go',
	input: { kind: 'file', extension: '.go' },
	args: (path) => [path],
	compile: (path, userArgs) => {
		const output = `${path}${process.platform === 'win32' ? '.exe' : '.bin'}`;
		return { args: ['build', ...userArgs, '-o', output, path], output };
	},
	versionArgs: ['version'],
	install: 'actions/setup-go',
	notes:
		'Script must declare `package main` and `func main()`. Compiled with `go build` then '
		+ 'executed directly so `os.Exit(n)` propagates (`go run` would always exit 1).',
};
