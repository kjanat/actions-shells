import { defaultExecutionSettings } from '#execution-settings';
import {
	chooseWorkspaceTemp,
	parseDeveloperEnvironment,
	visualStudioArgs,
	vsPwsh,
} from '#runtimes/visual-studio';
import { which } from '#which';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, openSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('#which', async importOriginal => {
	const mod = await importOriginal<typeof import('#which')>();
	return { ...mod, which: vi.fn(mod.which) };
});

vi.mock('node:child_process', async importOriginal => {
	const mod = await importOriginal<typeof import('node:child_process')>();
	return { ...mod, spawnSync: vi.fn(mod.spawnSync) };
});

vi.mock('node:fs', async importOriginal => {
	const fs = await importOriginal<typeof import('node:fs')>();
	return { ...fs, openSync: vi.fn(fs.openSync) };
});

describe('Visual Studio architectures', () => {
	it.each([
		['x64', 'x64'],
		['arm64', 'arm64'],
		['ia32', 'x86'],
	])(
		'uses the runner architecture %s for host and target',
		(runner, expected) => {
			expect(visualStudioArgs([], runner)).toEqual({
				host: expected,
				target: expected,
			});
		},
	);

	it('selects host and target independently and accepts both flag forms', () => {
		expect(
			visualStudioArgs(['--host-arch=AMD64', '--arch', 'aarch64'], 'arm64'),
		).toEqual({
			host: 'x64',
			target: 'arm64',
		});
		expect(visualStudioArgs(['--host-arch', 'x86'], 'x64')).toEqual({
			host: 'x86',
			target: 'x86',
		});
	});

	it.each([
		[['--arch'], 'Flag --arch requires a value'],
		[['--arch', 'wasm32'], '--arch expects x86, x64, arm, or arm64.'],
		[['--host-arch', 'arm'], '--host-arch expects x86, x64, or arm64.'],
		[['--other'], 'Unknown flag --other'],
		[['--hostArch=x64'], 'Unknown flag --hostArch'],
		[['x64'], 'Unexpected positional argument: x64'],
	])('rejects invalid arguments %j', (args, message) => {
		expect(() => visualStudioArgs(args)).toThrow(message);
	});
});

describe('Visual Studio developer environment', () => {
	it.each(['diagnostic output', 'null', '[]', '{"TEMP":4}'])(
		'reports malformed capture output',
		output => {
			expect(() => parseDeveloperEnvironment(output)).toThrow(
				'VsDevCmd.bat returned an invalid environment',
			);
		},
	);

	it.each(['failed', 'timed out'])(
		'reports a setup command that %s',
		outcome => {
			const tool = vi.mocked(which);
			const spawn = vi.mocked(spawnSync);
			tool.mockReturnValueOnce('vswhere.exe').mockReturnValueOnce(
				'VsDevCmd.bat',
			);
			spawn.mockReturnValueOnce({
				pid: 1,
				output: [],
				stdout: 'visual-studio',
				stderr: '',
				status: 0,
				signal: null,
			});
			spawn.mockReturnValueOnce({
				pid: 2,
				output: [],
				stdout: '',
				stderr: 'setup failed',
				status: outcome === 'failed' ? 1 : null,
				signal: null,
				...(outcome === 'timed out' && { error: new Error('timed out') }),
			});
			expect(() =>
				vsPwsh.check?.(['--arch', 'x64'], {}, defaultExecutionSettings)
			).toThrow(
				/VsDevCmd\.bat failed/,
			);
			expect(spawn.mock.lastCall?.[2]).toMatchObject({ timeout: 60_000 });
			spawn.mockClear();
		},
	);

	it('checks the architecture in the captured environment even with inherited developer-shell state', () => {
		const tool = vi.mocked(which);
		const spawn = vi.mocked(spawnSync);
		tool.mockReturnValueOnce('vswhere.exe').mockReturnValueOnce('VsDevCmd.bat');
		spawn.mockReturnValueOnce({
			pid: 1,
			output: [],
			stdout: 'visual-studio',
			stderr: '',
			status: 0,
			signal: null,
		});
		spawn.mockReturnValueOnce({
			pid: 2,
			output: [],
			stdout:
				'{"VSCMD_ARG_HOST_ARCH":"arm64","VSCMD_ARG_TGT_ARCH":"x86","VCToolsInstallDir":"visual-studio"}',
			stderr: '',
			status: 0,
			signal: null,
		});
		expect(() =>
			vsPwsh.check?.(['--host-arch', 'arm64', '--arch', 'x64'], {
				VSCMD_ARG_HOST_ARCH: 'arm64',
				VSCMD_ARG_TGT_ARCH: 'x86',
				VSCMD_VER: '18.0',
			}, defaultExecutionSettings)
		).toThrow('did not initialize MSVC for arm64 → x64');
		expect(spawn.mock.lastCall?.[1]).toEqual(expect.arrayContaining([
			expect.stringContaining('-host_arch=arm64 -arch=x64'),
		]));
		spawn.mockClear();
	});

	it('preserves strings in the captured environment', () => {
		expect(parseDeveloperEnvironment('{"Path":"example","VALUE":"a=b"}'))
			.toEqual({ Path: 'example', VALUE: 'a=b' });
	});
});

describe('workspace temporary directory', () => {
	it.each(['TMPDIR', 'RUNNER_TEMP'])(
		'continues after an unusable existing %s',
		key => {
			const workspace = mkdtempSync(
				path.join(os.tmpdir(), 'actions-shell-temp-test-'),
			);
			try {
				const primary = path.join(workspace, 'configured');
				const runner = path.join(workspace, 'runner');
				mkdirSync(primary);
				mkdirSync(runner);
				const rejected = key === 'TMPDIR' ? primary : runner;
				vi.mocked(openSync).mockImplementationOnce(() => {
					throw Object.assign(new Error('permission denied'), {
						code: 'EACCES',
					});
				});
				const env = {
					GITHUB_WORKSPACE: workspace,
					RUNNER_TEMP: runner,
					...(key === 'TMPDIR' && { TMPDIR: primary }),
				};
				const temp = chooseWorkspaceTemp(env);
				expect(vi.mocked(openSync).mock.lastCall?.[1]).toBe('wx');
				expect(readdirSync(rejected)).toEqual([]);
				if (key === 'TMPDIR') {
					expect(temp).toEqual({ path: runner, owned: false });
					expect(readdirSync(runner)).toEqual([]);
				} else {
					expect(temp?.owned).toBe(true);
					expect(path.dirname(temp?.path ?? '')).toBe(workspace);
				}
			} finally {
				rmSync(workspace, { recursive: true, force: true });
				vi.mocked(openSync).mockClear();
			}
		},
	);
});
