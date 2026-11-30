import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cli = path.resolve(import.meta.dirname, '../../cli.mjs');

describe.skipIf(process.platform !== 'win32' || process.env.ACTIONS_SHELL_TEST_VS !== '1')(
	'Visual Studio developer shells',
	() => {
		let workspace: string;
		beforeEach(() => {
			workspace = mkdtempSync(path.join(process.env.GITHUB_WORKSPACE ?? process.cwd(), 'test vs & ! %UNSET% '));
		});
		afterEach(() => rmSync(workspace, { recursive: true, force: true }));

		function run(runtime: string, source: string, env: NodeJS.ProcessEnv = {}) {
			const script = path.join(workspace, 'step');
			writeFileSync(script, source);
			const result = spawnSync(process.execPath, [cli, runtime, script], {
				cwd: workspace,
				env: {
					...process.env,
					GITHUB_WORKSPACE: workspace,
					RUNNER_TEMP: path.join(workspace, 'missing runner temp'),
					TMPDIR: path.join(workspace, 'missing tmpdir'),
					...env,
				},
				encoding: 'utf8',
				timeout: 60_000,
			});
			expect(result.error).toBeUndefined();
			expect(readFileSync(script, 'utf8')).toBe(source);
			return result;
		}

		it.each([
			['vs-pwsh', 'ACTIONS_SHELL_VS_PWSH_ARGS'],
			['vs-cmd', 'ACTIONS_SHELL_VS_CMD_ARGS'],
		])('passes %s architecture options to the toolchain check', (runtime, envKey) => {
			const doctor = (arch: string) =>
				spawnSync(process.execPath, [cli, 'doctor', runtime], {
					env: { ...process.env, [envKey]: `--arch ${arch}` },
					encoding: 'utf8',
					timeout: 60_000,
				});
			const ready = doctor('x86');
			expect(ready.error).toBeUndefined();
			expect(ready.status, ready.stdout + ready.stderr).toBe(0);

			const invalid = doctor('invalid');
			expect(invalid.error).toBeUndefined();
			expect(invalid.status).toBe(1);
			expect(invalid.stdout).toContain('prerequisite-check-failed');
			expect(invalid.stdout).toContain('--arch expects');
		});

		it('gives native tools a workspace temporary directory and stops on native failures', () => {
			const result = run(
				'msvc',
				[
					'if ((Get-Location).Path -cne $env:GITHUB_WORKSPACE) { throw "wrong working directory" }',
					'if ($env:TEMP -cne $env:TMPDIR -or $env:TMP -cne $env:TMPDIR) { throw "different temp directories" }',
					'if (-not (Test-Path -LiteralPath $env:TMPDIR -PathType Container)) { throw "missing TMPDIR" }',
					'if ($env:TMPDIR -notlike "$env:GITHUB_WORKSPACE\\.actions-shell-temp-*") { throw "wrong TMPDIR" }',
					'if ($env:ASHELL_PROBE -cne "a=b`nsecond line") { throw "missing environment value" }',
					'if ($env:VSCMD_ARG_TGT_ARCH -ne "x86") { throw "wrong MSVC target" }',
					'Get-Command cl.exe, link.exe | Out-Null',
					'cmd.exe /d /c exit 37',
					'Write-Output "unreachable"',
				].join('\n'),
				{ ACTIONS_SHELL_VS_PWSH_ARGS: '--arch x86', ASHELL_PROBE: 'a=b\nsecond line' },
			);
			expect(result.status, result.stderr).toBe(37);
			expect(result.stdout).not.toContain('unreachable');
			expect(readdirSync(workspace)).toEqual(['step']);
		});

		it('preserves batch exit codes and reuses an existing same-drive MSYS TMPDIR', () => {
			const temp = path.join(workspace, 'user temp');
			mkdirSync(temp);
			const msys = `/${temp.replace(/^([a-z]):/i, '$1').replaceAll('\\', '/')}`;
			const result = run(
				'vs-cmd',
				[
					'@echo off',
					'if /i not "%TMPDIR%"=="%EXPECTED_TEMP%" exit /b 101',
					'where.exe cl.exe >nul || exit /b 102',
					'exit /b 23',
				].join('\r\n'),
				{ TMPDIR: msys, EXPECTED_TEMP: temp },
			);
			expect(result.status, result.stderr).toBe(23);
			expect(readdirSync(workspace)).toEqual(['step', 'user temp']);
		});
	},
);
