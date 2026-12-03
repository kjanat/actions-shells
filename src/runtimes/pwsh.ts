import { launch, versionCheck } from '#runtimes/pwsh/index';
import type { RuntimeAdapter } from '#types';
import { resolve } from 'node:path';

export const pwsh: RuntimeAdapter = {
	name: 'pwsh',
	title: 'PowerShell',
	command: 'pwsh',
	input: { kind: 'file', extension: '.ps1' },
	args: (path, userArgs) => /* dprint-ignore */ [
		'-NoLogo',
		'-NoProfile',
		'-NonInteractive',
		...userArgs,
		'-CommandWithArgs', launch, resolve(path),
	],
	versionArgs: /* dprint-ignore */ [
		'-NoLogo',
		'-NoProfile',
		'-NonInteractive',
		'-Command', `${versionCheck}; $PSVersionTable.PSVersion.ToString()`,
	],
	install: 'PowerShell 7.4 or newer on the runner',
	notes:
		'Stops on PowerShell errors and failing native commands. Preferences are set at invocation time.',
};
