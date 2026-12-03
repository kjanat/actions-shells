import type { ExecutionSettings } from '#execution-settings';
import { defaultExecutionSettings } from '#execution-settings';
import { resolveRuntime } from '#registry';
import {
	buildInvocation,
	resolveCommand,
	runScript,
	RuntimeNotFoundError,
} from '#run';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const commandOverride = (tool: string, command: string): ExecutionSettings => ({
	...defaultExecutionSettings,
	tools: { [tool]: { command, args: [] } },
});

const get = (n: string) => {
	const a = resolveRuntime(n);
	if (!a) throw new Error(n);
	return a;
};

describe('resolveCommand', () => {
	it('selects a compatible fallback and rejects a mismatched override', () => {
		const adapter = {
			...get('python3.11'),
			command: '/missing/python',
			fallbackCommands: [process.execPath],
			requiredVersion: /^v\d+\./,
		};
		expect(resolveCommand(adapter).resolved).toBe(process.execPath);
		expect(
			resolveCommand(
				get('python3.11'),
				{ PATH: '' },
				commandOverride('python3.11', process.execPath),
			).resolved,
		).toBeUndefined();
	});
	it('falls back to alternative executables', () => {
		const python = get('python');
		const r = resolveCommand(python);
		if (r.resolved) expect(['python3', 'python']).toContain(r.command);
	});

	it('honours a command override without trying fallbacks', () => {
		const lua = get('lua');
		const r = resolveCommand(
			lua,
			{ PATH: '' },
			commandOverride('lua', '/nope/lua'),
		);
		expect(r.command).toBe('/nope/lua');
		expect(r.resolved).toBeUndefined();
	});
});

describe('buildInvocation', () => {
	it('throws a helpful error for missing runtimes', () => {
		expect(() =>
			buildInvocation({
				adapter: get('julia'),
				scriptPath: '/x',
				userArgs: [],
				env: { PATH: '' },
			})
		)
			.toThrow(RuntimeNotFoundError);
	});

	it('produces a compile stage for go', () => {
		const dir = mkdtempSync(path.join(os.tmpdir(), 'actions-shell-inv-'));
		try {
			const f = path.join(dir, 'script');
			writeFileSync(f, '');
			const inv = buildInvocation({
				adapter: get('go'),
				scriptPath: f,
				userArgs: ['-tags=x'],
				settings: commandOverride('go', process.execPath),
			});
			expect(inv.compile?.args).toEqual([
				'build',
				'-tags=x',
				'-o',
				inv.compile?.output,
				`${f}.go`,
			]);
			expect(inv.run.executable).toBe(inv.compile?.output);
			expect(inv.run.args).toEqual([]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('buildInvocation cleanup', () => {
	const failingAdapter = (stage: 'compile' | 'args') => ({
		...get('node'),
		command: process.execPath,
		input: { kind: 'file', extension: '.js' } as const,
		...(stage === 'compile'
			? {
				compile: () => {
					throw new Error('compile callback failed');
				},
			}
			: {
				args: () => {
					throw new Error('args callback failed');
				},
			}),
	});

	it.each(['compile', 'args'] as const)(
		'removes the prepared sibling when the %s callback throws',
		async (stage) => {
			const dir = mkdtempSync(path.join(os.tmpdir(), 'actions-shell-inv-'));
			try {
				const script = path.join(dir, 'step');
				writeFileSync(script, '');
				await expect(
					runScript({
						adapter: failingAdapter(stage),
						scriptPath: script,
						userArgs: [],
					}),
				).rejects.toThrow(`${stage} callback failed`);
				expect(existsSync(`${script}.js`)).toBe(false);
				expect(existsSync(script)).toBe(true);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	);
});

describe('runScript', () => {
	it('propagates the exit code of the runtime (using node as the runtime)', async () => {
		const dir = mkdtempSync(path.join(os.tmpdir(), 'actions-shell-run-'));
		try {
			const f = path.join(dir, 'script');
			writeFileSync(f, 'process.exit(42)');
			const code = await runScript({
				adapter: get('node'),
				scriptPath: f,
				userArgs: [],
			});
			expect(code).toBe(42);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

it('preserves the execution status and attempts both cleanup paths after teardown failures', async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'actions-shell-cleanup-'));
	const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() =>
		true
	);
	try {
		const script = path.join(dir, 'step');
		writeFileSync(script, 'process.exit(42)');
		const adapter = {
			...get('node'),
			input: { kind: 'file', extension: '.js' } as const,
			prepare: (p: string) => ({
				path: p,
				stages: [],
				env: process.env,
				teardown: async () => {
					throw new Error('teardown failed');
				},
				cleanup: () => {
					throw new Error('package cleanup failed');
				},
			}),
		};
		expect(await runScript({ adapter, scriptPath: script, userArgs: [] })).toBe(
			42,
		);
		expect(existsSync(`${script}.js`)).toBe(false);
		expect(stderr).toHaveBeenCalledWith(
			expect.stringContaining('teardown failed'),
		);
		expect(stderr).toHaveBeenCalledWith(
			expect.stringContaining('package cleanup failed'),
		);
	} finally {
		stderr.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
});
