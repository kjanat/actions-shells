import { planSpawn } from '#spawn-args';
import { spawnSync } from 'node:child_process';
import {
	copyFileSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(path.join(os.tmpdir(), 'actions-shell-setup-'));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function environmentWithoutActionInputs(): NodeJS.ProcessEnv {
	return Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !name.startsWith('INPUT_')),
	);
}

function runAsGitHubActionMain(
	entry: string,
	inputs: { doctor: string; runtimes: string },
	extraEnvironment: NodeJS.ProcessEnv = {},
) {
	const files = {
		path: path.join(dir, 'github_path'),
		env: path.join(dir, 'github_env'),
		output: path.join(dir, 'github_output'),
	};
	for (const file of Object.values(files)) writeFileSync(file, '');
	const result = spawnSync(process.execPath, [entry], {
		encoding: 'utf8',
		env: {
			...environmentWithoutActionInputs(),
			RUNNER_TEMP: dir,
			GITHUB_PATH: files.path,
			GITHUB_ENV: files.env,
			GITHUB_OUTPUT: files.output,
			INPUT_DOCTOR: inputs.doctor,
			INPUT_RUNTIMES: inputs.runtimes,
			...extraEnvironment,
		},
		windowsHide: true,
	});
	return { result, files };
}

function runThroughShim(binDir: string) {
	const script = path.join(dir, 'step');
	writeFileSync(script, 'console.log("via shim")');
	const shim = path.join(
		binDir,
		process.platform === 'win32' ? 'actions-shell.cmd' : 'actions-shell',
	);
	const plan = planSpawn(shim, ['node', script]);
	return spawnSync(plan.file, plan.args, {
		env: plan.env,
		encoding: 'utf8',
		windowsHide: true,
		windowsVerbatimArguments: plan.windowsVerbatimArguments,
	});
}

function expectShimsInstalled(
	files: { path: string; env: string; output: string },
	cliFileName: string,
): string {
	const binDir = readFileSync(files.path, 'utf8').trim();
	expect(binDir).toBe(path.join(dir, 'actions-shell', 'bin'));
	for (const name of [
		'actions-shell',
		'actions-shell.cmd',
		'actions-shells',
		'actions-shells.cmd',
	]) {
		expect(existsSync(path.join(binDir, name))).toBe(true);
	}
	expect(readFileSync(files.env, 'utf8')).toMatch(
		new RegExp(
			`^ACTIONS_SHELL_CLI<<actions-shell_[0-9a-f-]+\\r?\\n.*${
				cliFileName.replace('.', '\\.')
			}\\r?\\n`,
		),
	);
	expect(readFileSync(files.output, 'utf8')).toContain('bin-dir<<');
	return binDir;
}

describe('GitHub Action bundle', () => {
	it('installs shims that run the CLI from the same single file', () => {
		const action = path.join(dir, 'action.mjs');
		copyFileSync(path.join(ROOT, 'action.mjs'), action);

		const { result, files } = runAsGitHubActionMain(action, {
			doctor: 'false',
			runtimes: '',
		});
		expect(result.status, result.stderr + result.stdout).toBe(0);

		const shim = runThroughShim(expectShimsInstalled(files, 'action.mjs'));
		expect(shim.stdout.trim(), shim.stderr).toBe('via shim');
		expect(shim.status).toBe(0);

		const help = spawnSync(process.execPath, [action, '--help', '--json'], {
			encoding: 'utf8',
		});
		expect(help.status, help.stderr).toBe(0);
		expect(JSON.parse(help.stdout)).toHaveProperty('schemaVersion');
	});

	it('runs the doctor for each comma- or space-separated runtime input', () => {
		const action = path.join(dir, 'action.mjs');
		copyFileSync(path.join(ROOT, 'action.mjs'), action);

		const { result } = runAsGitHubActionMain(action, {
			doctor: 'true',
			runtimes: 'node, node  node',
		});
		expect(result.status, result.stderr + result.stdout).toBe(0);
		expect(result.stdout.match(/runtime:\s+node/g)).toHaveLength(3);
	});

	it('fails the step when a requested runtime is not ready', () => {
		const action = path.join(dir, 'action.mjs');
		copyFileSync(path.join(ROOT, 'action.mjs'), action);

		const { result } = runAsGitHubActionMain(
			action,
			{ doctor: 'True', runtimes: 'node' },
			{ ACTIONS_SHELL_NODE_COMMAND: path.join(dir, 'missing-node') },
		);
		expect(result.status, result.stderr + result.stdout).toBe(1);
		expect(result.stdout).toMatch(/status:\s+missing/);
		expect(result.stdout).toContain(
			'::error::runtimes not ready: node',
		);
	});

	it('applies command overrides to a versioned runtime named in the runtimes input', () => {
		const action = path.join(dir, 'action.mjs');
		copyFileSync(path.join(ROOT, 'action.mjs'), action);
		const missingPython = path.join(dir, 'missing-python');

		const { result } = runAsGitHubActionMain(
			action,
			{ doctor: 'true', runtimes: 'node, py3.11' },
			{ ACTIONS_SHELL_PYTHON3_11_COMMAND: missingPython },
		);
		expect(result.status, result.stderr + result.stdout).toBe(1);
		expect(result.stdout).toContain(missingPython);
		expect(result.stdout).toContain('::error::runtimes not ready: py3.11');
	});

	it('applies command overrides to a versioned runtime named in an attached runtimes flag', () => {
		const action = path.join(dir, 'action.mjs');
		copyFileSync(path.join(ROOT, 'action.mjs'), action);
		const missingPython = path.join(dir, 'missing-python');

		const result = spawnSync(
			process.execPath,
			[action, '--doctor', '--runtimes=node,py3.11'],
			{
				encoding: 'utf8',
				env: {
					...environmentWithoutActionInputs(),
					RUNNER_TEMP: dir,
					GITHUB_PATH: path.join(dir, 'github_path'),
					GITHUB_ENV: path.join(dir, 'github_env'),
					GITHUB_OUTPUT: path.join(dir, 'github_output'),
					ACTIONS_SHELL_PYTHON3_11_COMMAND: missingPython,
				},
				windowsHide: true,
			},
		);
		expect(result.status, result.stderr + result.stdout).toBe(1);
		expect(result.stdout).toContain(missingPython);
		expect(result.stdout).toContain('::error::runtimes not ready: py3.11');
	});

	it('installs nothing outside the action process, where the runner provides no inputs', () => {
		const action = path.join(dir, 'action.mjs');
		copyFileSync(path.join(ROOT, 'action.mjs'), action);
		const githubPath = path.join(dir, 'github_path');
		writeFileSync(githubPath, '');

		const result = spawnSync(process.execPath, [action], {
			encoding: 'utf8',
			env: {
				...environmentWithoutActionInputs(),
				RUNNER_TEMP: dir,
				GITHUB_PATH: githubPath,
			},
			windowsHide: true,
		});
		expect(result.status, result.stderr + result.stdout).toBe(2);
		expect(result.stderr).toContain('INPUT_RUNTIMES');
		expect(readFileSync(githubPath, 'utf8')).toBe('');
		expect(existsSync(path.join(dir, 'actions-shell', 'bin'))).toBe(false);
	});
});

describe('npm setup-actions-shells', () => {
	it('installs shims that run the package cli export', () => {
		const { result, files } = runAsGitHubActionMain(
			path.join(ROOT, 'dist/setup.mjs'),
			{ doctor: 'false', runtimes: '' },
		);
		expect(result.status, result.stderr + result.stdout).toBe(0);
		expect(readFileSync(files.output, 'utf8')).toContain(
			path.join(ROOT, 'dist/cli.mjs'),
		);

		const shim = runThroughShim(expectShimsInstalled(files, 'cli.mjs'));
		expect(shim.stdout.trim(), shim.stderr).toBe('via shim');
		expect(shim.status).toBe(0);
	});
});
