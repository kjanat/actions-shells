import {
	addPath,
	debug,
	exportVariable,
	info,
	setFailed,
	setOutput,
} from '#actions';
import pkg from '#pkg' with { type: 'json' };
import { writeShims } from '#shim';
import os from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';

export type ActionsShellInstallationOutcome = 'installed' | 'failed';

export function installActionsShellShims(
	cliPath: string,
): ActionsShellInstallationOutcome {
	try {
		const binDir = path.join(
			env['RUNNER_TEMP'] || os.tmpdir(),
			'actions-shell',
			'bin',
		);
		const written = writeShims({ binDir, nodePath: execPath, cliPath });

		addPath(binDir);
		exportVariable('ACTIONS_SHELL_CLI', cliPath);
		setOutput('bin-dir', binDir);
		setOutput('cli', cliPath);
		setOutput('version', pkg.version);
		info(`actions-shell ${pkg.version} installed to ${binDir}`);
		debug(`shims: ${written.join(', ')}`);
		return 'installed';
	} catch (e) {
		setFailed(e instanceof Error ? e.message : String(e));
		return 'failed';
	}
}
