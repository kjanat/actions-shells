import {
	readExecutionSettings,
	splitShellWords,
} from '#commands/read-execution-settings';
import { doctor } from '#doctor';
import type { ExecutionSettings } from '#execution-settings';
import { buildInvocation, runScript } from '#run';
import { cross } from '#runtimes/cross';
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let dir: string;
let script: string;
let env: NodeJS.ProcessEnv;
let settings: ExecutionSettings;
const crossSettings = (environment: NodeJS.ProcessEnv) =>
	readExecutionSettings(
		[cross, ...(cross.requirements?.(environment) ?? [])],
		environment,
	);
beforeEach(async () => {
	dir = mkdtempSync(path.join(os.tmpdir(), "actions-shell-test 'cross "));
	script = path.join(dir, 'input');
	writeFileSync(script, 'println!("hello");');
	const helper = path.join(dir, 'helper.mjs');
	writeFileSync(
		helper,
		`
		import fs from 'node:fs';
		const dir = process.argv[process.argv.indexOf('--pkg-path') + 1];
		fs.writeFileSync(process.env.TEST_PACKAGE_PATH, dir);
		if (process.env.TEST_CANCEL_AT === 'preparation') {
			process.on('SIGTERM', () => {});
			fs.writeFileSync(process.env.TEST_READY, String(process.pid));
			await new Promise(resolve => setTimeout(resolve, 60_000));
		}
		fs.writeFileSync(dir + '/Cargo.toml', '[package]');
		process.exit(Number(process.env.TEST_PREPARE_EXIT ?? 0));
	`,
	);
	const runner = path.join(dir, 'runner.mjs');
	writeFileSync(
		runner,
		`
		import fs from 'node:fs';
		const manifest = process.argv.at(-1);
		if (!fs.existsSync(manifest)) throw new Error('package was not prepared');
		fs.writeFileSync(process.env.TEST_EXECUTED, 'yes');
		if (process.env.TEST_CANCEL_AT) {
			process.on('SIGTERM', () => {});
			fs.writeFileSync(process.env.TEST_READY, String(process.pid));
			await new Promise(resolve => setTimeout(resolve, 60_000));
		}
		process.exit(42);
	`,
	);
	const engine = path.join(dir, 'engine.mjs');
	writeFileSync(
		engine,
		`#!${process.execPath}
import fs from 'node:fs';
const [op, ...args] = process.argv.slice(2);
fs.appendFileSync(process.env.TEST_ENGINE_LOG, JSON.stringify([op, ...args]) + '\\n');
if (process.env.TEST_ENGINE_STALL === '1') {
	process.on('SIGTERM', () => {});
	fs.writeFileSync(process.env.TEST_READY, String(process.pid));
	await new Promise(resolve => setTimeout(resolve, 60_000));
}
const marker = process.env.TEST_CONTAINER;
if (op === 'info') {
	console.log('fake engine ready');
} else if (op === 'ps') {
	const name = args.find(arg => arg.startsWith('name=')).slice(5);
	if (fs.existsSync(marker)) console.log(name);
	else if (process.env.TEST_CANCEL_AT === 'startup' && !fs.existsSync(marker + '.created')) {
		fs.writeFileSync(marker + '.created', '');
		fs.writeFileSync(marker, '');
	}
} else if (op === 'rm') {
	if (!fs.existsSync(marker + '.retried') && process.env.TEST_CANCEL_AT) {
		fs.writeFileSync(marker + '.retried', '');
		process.exit(1);
	}
	fs.rmSync(marker, { force: true });
}
`,
		{ mode: 0o755 },
	);

	env = {
		...process.env,
		ACTIONS_SHELL_CROSS_COMMAND: process.execPath,
		ACTIONS_SHELL_CROSS_ARGS: `"${runner}"`,
		ACTIONS_SHELL_RUST_SCRIPT_COMMAND: process.execPath,
		ACTIONS_SHELL_RUST_SCRIPT_ARGS: `"${helper}"`,
		ACTIONS_SHELL_RUSTUP_COMMAND: process.execPath,
		ACTIONS_SHELL_CROSS_CONTAINER_ENGINE_COMMAND: engine,
		TEST_PACKAGE_PATH: path.join(dir, 'package-path'),
		TEST_EXECUTED: path.join(dir, 'executed'),
		TEST_READY: path.join(dir, 'ready'),
		TEST_CONTAINER: path.join(dir, 'container'),
		TEST_ENGINE_LOG: path.join(dir, 'engine-log'),
	};
	settings = await crossSettings(env);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(process.platform !== 'linux')('cross preparation', () => {
	it('executes the generated package, preserves its exit code, and removes only owned files', async () => {
		const code = await runScript({
			adapter: cross,
			settings,
			scriptPath: script,
			userArgs: ['--target', 'aarch64-unknown-linux-gnu'],
			env,
		});
		expect(code).toBe(42);
		expect(readFileSync(env.TEST_EXECUTED as string, 'utf8')).toBe('yes');
		expect(existsSync(readFileSync(env.TEST_PACKAGE_PATH as string, 'utf8')))
			.toBe(false);
		expect(readFileSync(script, 'utf8')).toBe('println!("hello");');
	});

	it('stops on a failed preparation stage and still cleans the package', async () => {
		env.TEST_PREPARE_EXIT = '23';
		const code = await runScript({
			adapter: cross,
			settings,
			scriptPath: script,
			userArgs: ['--target=x86_64-unknown-linux-musl'],
			env,
		});
		expect(code).toBe(23);
		expect(existsSync(env.TEST_EXECUTED as string)).toBe(false);
		expect(existsSync(readFileSync(env.TEST_PACKAGE_PATH as string, 'utf8')))
			.toBe(false);
	});

	it('keeps the generated package when requested', async () => {
		env.ACTIONS_SHELL_KEEP = '1';
		settings = await crossSettings(env);
		await runScript({
			adapter: cross,
			settings,
			scriptPath: script,
			userArgs: ['--target=x86_64-unknown-linux-musl'],
			env,
		});
		const packageDir = readFileSync(env.TEST_PACKAGE_PATH as string, 'utf8');
		try {
			expect(existsSync(path.join(packageDir, 'Cargo.toml'))).toBe(true);
		} finally {
			rmSync(packageDir, { recursive: true, force: true });
		}
	});

	it('mounts workspace and GitHub files without placing environment values in command arguments', () => {
		const output = path.join(dir, 'output');
		writeFileSync(output, '');
		const inv = buildInvocation({
			adapter: cross,
			settings,
			scriptPath: script,
			userArgs: ['+stable', '--target', 'aarch64-unknown-linux-gnu'],
			env: {
				...env,
				GITHUB_WORKSPACE: dir,
				GITHUB_OUTPUT: output,
				PRIVATE_TEST_VALUE: 'private',
				CROSS_CONTAINER_OPTS: '--network host',
			},
		});
		try {
			const args = splitShellWords(
				inv.preparation?.env.CROSS_CONTAINER_OPTS ?? '',
			);
			expect(args.slice(0, 2)).toEqual(['--network', 'host']);
			expect(args).toContain(`${dir}:${dir}`);
			expect(args).toContain(`${output}:${output}`);
			expect(args).toContain('GITHUB_OUTPUT');
			expect(args).not.toContain('PRIVATE_TEST_VALUE');
			expect(args.join(' ')).not.toContain('private');
			expect(inv.run.args.slice(1, 3)).toEqual(['+stable', 'run']);
			expect(inv.run.args.at(-1)).toBe(inv.preparation?.path);
		} finally {
			inv.preparation?.cleanup();
		}
	});

	it.each([
		[[], 'requires --target'],
		[['--', '--target=x'], 'requires --target'],
		[['--target'], 'needs a target triple'],
		[['--target', '--', 'x'], 'needs a target triple'],
		[['--target='], 'needs a target triple'],
		[['--target=x', '--target=y'], 'one --target'],
		[['--target=x', '--manifest-path=other'], 'manages --manifest-path'],
	])('rejects invalid adapter arguments %j', (args, error) => {
		expect(() =>
			buildInvocation({
				adapter: cross,
				settings,
				scriptPath: script,
				userArgs: args,
				env,
			})
		).toThrow(error);
	});

	it('keeps Cargo options before the managed manifest and program arguments after the separator', () => {
		const program = [
			'--',
			'greeting',
			'--target',
			'app-target',
			'--manifest-path',
			'app.toml',
			'--',
			'',
		];
		const inv = buildInvocation({
			adapter: cross,
			settings,
			scriptPath: script,
			userArgs: [
				'+stable',
				'--release',
				'--target=x86_64-unknown-linux-musl',
				...program,
			],
			env,
		});
		try {
			expect(inv.run.args.slice(1)).toEqual([
				'+stable',
				'run',
				'--release',
				'--target=x86_64-unknown-linux-musl',
				'--manifest-path',
				inv.preparation?.path,
				...program,
			]);
		} finally {
			inv.preparation?.cleanup();
		}
	});

	it.each([
		['CROSS_REMOTE', 'true', 'requires a local'],
		['CROSS_CONTAINER_IN_CONTAINER', '1', 'requires a local'],
		[
			'ACTIONS_SHELL_CROSS_CONTAINER_ENGINE_ARGS',
			'--context alternate',
			'engine executable only',
		],
	])(
		'rejects %s consistently before using the engine',
		async (key, value, detail) => {
			const invalid = { ...env, [key]: value };
			const doctorEnvironment = { ...invalid, ACTIONS_SHELL_CROSS_ARGS: '' };
			const report = doctor(
				cross,
				doctorEnvironment,
				await crossSettings(doctorEnvironment),
			);
			const invalidSettings = await crossSettings(invalid);
			expect(report.status).toBe('prerequisite-check-failed');
			expect(report.detail).toContain(detail);
			expect(() =>
				buildInvocation({
					adapter: cross,
					scriptPath: script,
					userArgs: ['--target=x'],
					env: invalid,
					settings: invalidSettings,
				})
			)
				.toThrow(detail);
			expect(existsSync(env.TEST_ENGINE_LOG as string)).toBe(false);
		},
	);

	it('checks and reconciles a container through the same configured engine', async () => {
		const doctorEnvironment = {
			...env,
			ACTIONS_SHELL_CROSS_ARGS: '',
			ACTIONS_SHELL_RUST_SCRIPT_ARGS: '',
		};
		const report = doctor(
			cross,
			doctorEnvironment,
			await crossSettings(doctorEnvironment),
		);
		expect(report.status).toBe('ready');
		writeFileSync(env.TEST_CONTAINER as string, '');
		expect(
			await runScript({
				adapter: cross,
				settings,
				scriptPath: script,
				userArgs: ['--target=x'],
				env,
			}),
		).toBe(42);
		expect(existsSync(env.TEST_CONTAINER as string)).toBe(false);
		const log = readFileSync(env.TEST_ENGINE_LOG as string, 'utf8');
		expect(log).toContain('["info"]');
		expect(log).toContain('["rm","--force","actions-shell-cross-');
	});

	it(
		'returns the execution result when an unresponsive engine exhausts the cleanup deadline',
		async () => {
			env.TEST_ENGINE_STALL = '1';
			const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() =>
				true
			);
			try {
				const start = performance.now();
				expect(
					await runScript({
						adapter: cross,
						settings,
						scriptPath: script,
						userArgs: ['--target=x'],
						env,
					}),
				).toBe(42);
				expect(performance.now() - start).toBeLessThan(8000);
				expect(stderr).toHaveBeenCalledWith(
					expect.stringContaining('exceeded the cleanup deadline'),
				);
				const pid = Number(readFileSync(env.TEST_READY as string, 'utf8'));
				await vi.waitFor(() =>
					expect(() => process.kill(pid, 0)).toThrow('ESRCH')
				);
				expect(
					existsSync(readFileSync(env.TEST_PACKAGE_PATH as string, 'utf8')),
				).toBe(false);
			} finally {
				stderr.mockRestore();
			}
		},
		10_000,
	);

	it.each(['preparation', 'startup', 'execution'])(
		'bounds cancellation during %s and reconciles containers',
		async phase => {
			env.TEST_CANCEL_AT = phase;
			if (phase === 'execution') {
				writeFileSync(env.TEST_CONTAINER as string, '');
			}
			const controller = new AbortController();
			const execution = runScript({
				adapter: cross,
				settings,
				scriptPath: script,
				userArgs: ['--target=x'],
				env,
				signal: controller.signal,
			});
			try {
				await vi.waitFor(
					() => expect(existsSync(env.TEST_READY as string)).toBe(true),
					{ timeout: 5000 },
				);
				const pid = Number(readFileSync(env.TEST_READY as string, 'utf8'));
				controller.abort();
				expect(await execution).toBe(143);
				expect(() => process.kill(pid, 0)).toThrow('ESRCH');
				expect(
					existsSync(readFileSync(env.TEST_PACKAGE_PATH as string, 'utf8')),
				).toBe(false);
				expect(existsSync(env.TEST_CONTAINER as string)).toBe(false);
				expect(existsSync(`${env.TEST_CONTAINER}.retried`)).toBe(
					phase !== 'preparation',
				);
			} finally {
				controller.abort();
				await execution;
			}
		},
		15_000,
	);

	it('reports a missing package generator before allocating a package', async () => {
		const missingGenerator = {
			...env,
			ACTIONS_SHELL_RUST_SCRIPT_COMMAND: '/missing/rust-script',
		};
		const missingGeneratorSettings = await crossSettings(missingGenerator);
		expect(() => buildInvocation({
			adapter: cross,
			scriptPath: script,
			userArgs: ['--target=x'],
			env: missingGenerator,
			settings: missingGeneratorSettings,
		})).toThrow('rust-script');
	});
});

it('doctor distinguishes a missing prerequisite from an installed primary command', () => {
	const report = doctor({
		name: 'example',
		title: 'Example',
		command: process.execPath,
		input: { kind: 'file' },
		args: (p) => [p],
		requirements: () => [{
			name: 'helper',
			title: 'Helper',
			command: '/missing/helper',
		}],
	});
	expect(report.status).toBe('prerequisite-check-failed');
	expect(report.requirements?.[0]?.status).toBe('missing');
});
