import type { ExecutionSettings } from '#execution-settings';
import { toolInvocation } from '#execution-settings';
import { rustScript } from '#runtimes/rust-script';
import type {
	PreparationContext,
	RuntimeAdapter,
	RuntimePreparation,
	RuntimeTool,
} from '#types';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
	copyFileSync,
	existsSync,
	mkdtempSync,
	rmSync,
	statSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const githubFiles = [
	'GITHUB_OUTPUT',
	'GITHUB_ENV',
	'GITHUB_PATH',
	'GITHUB_STEP_SUMMARY',
	'GITHUB_STATE',
];

export function crossEngineTool(env: NodeJS.ProcessEnv): RuntimeTool {
	return {
		name: 'cross-container-engine',
		title: 'Cross container engine',
		command: env.CROSS_CONTAINER_ENGINE || 'docker',
		fallbackCommands: env.CROSS_CONTAINER_ENGINE ? [] : ['podman'],
		versionArgs: ['info'],
		install: 'Docker or Podman with a running local container engine',
	};
}

function requirements(env: NodeJS.ProcessEnv): RuntimeTool[] {
	return [
		rustScript,
		{
			name: 'rustup',
			title: 'Rustup',
			command: 'rustup',
			install: 'dtolnay/rust-toolchain',
		},
		crossEngineTool(env),
	];
}

function validateConfig(
	_: readonly string[],
	env: NodeJS.ProcessEnv,
	settings: ExecutionSettings,
): void {
	for (const key of ['CROSS_REMOTE', 'CROSS_CONTAINER_IN_CONTAINER']) {
		if (env[key] === '1' || env[key] === 'true') {
			throw new Error(
				`actions-shell: cross requires a local container engine on the host (${key} is enabled).`,
			);
		}
	}
	if (toolInvocation(crossEngineTool(env), settings).extraArgs.length) {
		throw new Error(
			'actions-shell: Cross accepts a container engine executable only. Use engine configuration or a wrapper instead of ACTIONS_SHELL_CROSS_CONTAINER_ENGINE_ARGS.',
		);
	}
}

function runEngine(
	engine: string,
	args: string[],
	env: NodeJS.ProcessEnv,
	deadline: number,
): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(engine, args, {
			env,
			detached: true,
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let stdout = '';
		let stderr = '';
		child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
			stdout = (stdout + chunk).slice(-65536);
		});
		child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
			stderr = (stderr + chunk).slice(-4096);
		});
		const timer = setTimeout(() => {
			try {
				if (child.pid) process.kill(-child.pid, 'SIGKILL');
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
					reject(error);
				}
			} finally {
				child.stdout.destroy();
				child.stderr.destroy();
				child.unref();
			}
			reject(
				new Error(`container engine ${args[0]} exceeded the cleanup deadline`),
			);
		}, Math.max(1, deadline - Date.now()));
		child.once('error', (error) => {
			clearTimeout(timer);
			reject(error);
		});
		child.once('close', (code) => {
			clearTimeout(timer);
			if (code === 0) resolve(stdout);
			else {
				reject(
					new Error(
						`container engine ${args[0]} failed (${
							code ?? 'no exit status'
						}): ${stderr.trim()}`,
					),
				);
			}
		});
	});
}

async function reconcileContainer(
	engine: string,
	container: string,
	env: NodeJS.ProcessEnv,
	interrupted: boolean,
): Promise<void> {
	const deadline = Date.now() + 4000;
	const run = (args: string[]) => runEngine(engine, args, env, deadline);
	let error: unknown;
	for (let attempt = 0; attempt < 4 && Date.now() < deadline; attempt++) {
		try {
			const stdout = await run(/* dprint-ignore */ [
				'ps',
				'-a',
				'--filter', `name=${container}`,
				'--format', '{{.Names}}',
			]);
			const present = stdout.split(/\r?\n/).some((name) =>
				name.trim() === container
			);
			if (present) await run(['rm', '--force', container]);
			if (!interrupted) return;
			error = undefined;
		} catch (cause) {
			error = cause;
		}
		const retryDelay = [200, 500, 1300][attempt];
		if (retryDelay !== undefined) {
			await delay(Math.min(retryDelay, Math.max(0, deadline - Date.now())));
		}
	}
	if (error) {
		throw new Error(
			`container ${container}: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
}

function splitCrossArgs(
	args: readonly string[],
): { options: string[]; program: string[] } {
	const separator = args.indexOf('--');
	return {
		options: args.slice(0, separator < 0 ? args.length : separator),
		program: separator < 0 ? [] : args.slice(separator),
	};
}

function crossArgs(manifest: string, userArgs: readonly string[]): string[] {
	const { options: args, program } = splitCrossArgs(userArgs);
	const toolchain = args[0]?.startsWith('+') ? [args.shift() as string] : [];
	return /* dprint-ignore */ [
		...toolchain,
		'run', ...args,
		'--manifest-path', manifest,
		...program,
	];
}

function validateArgs(userArgs: readonly string[]): void {
	const { options: args } = splitCrossArgs(userArgs);
	let target: string | undefined;
	for (const [i, arg] of args.entries()) {
		if (arg === '--manifest-path' || arg.startsWith('--manifest-path=')) {
			throw new Error(
				'actions-shell: cross manages --manifest-path for the inline script.',
			);
		}
		if (arg === '--target' || arg.startsWith('--target=')) {
			if (target !== undefined) {
				throw new Error(
					'actions-shell: cross accepts one --target per script.',
				);
			}
			target = arg === '--target' ? args[i + 1] : arg.slice('--target='.length);
			if (!target || target.startsWith('-')) {
				throw new Error('actions-shell: cross --target needs a target triple.');
			}
		}
	}
	if (!target) {
		throw new Error(
			'actions-shell: cross requires --target <triple> before the script path.',
		);
	}
}

// CROSS_CONTAINER_OPTS is parsed by Cross, not passed to a host shell.
const quote = (value: string) => `'${value.replaceAll("'", "'\"'\"'")}'`;

function containerEnv(env: NodeJS.ProcessEnv, name: string): NodeJS.ProcessEnv {
	const opts: string[] = ['--name', name];
	const mounted = new Set<string>();
	const mount = (value: string) => {
		const absolute = path.resolve(value);
		if (absolute.includes(':')) {
			throw new Error(
				'actions-shell: cross mount paths cannot contain a colon.',
			);
		}
		if (!mounted.has(absolute)) {
			opts.push('--volume', `${absolute}:${absolute}`);
			mounted.add(absolute);
		}
	};
	mount(process.cwd());
	if (env.GITHUB_WORKSPACE) {
		if (!statSync(env.GITHUB_WORKSPACE).isDirectory()) {
			throw new Error('GITHUB_WORKSPACE must be a directory.');
		}
		mount(env.GITHUB_WORKSPACE);
		opts.push('--env', 'GITHUB_WORKSPACE');
	}
	for (const key of githubFiles) {
		const value = env[key];
		if (!value) continue;
		if (!path.isAbsolute(value) || !statSync(value).isFile()) {
			throw new Error(`${key} must name an existing absolute file.`);
		}
		mount(value);
		opts.push('--env', key);
	}
	for (const key of ['GITHUB_ACTIONS', 'CI']) {
		if (env[key] !== undefined) opts.push('--env', key);
	}
	const config = env.CROSS_CONFIG
		|| (existsSync('Cross.toml') ? path.resolve('Cross.toml') : undefined);
	return {
		...env,
		...(config ? { CROSS_CONFIG: path.resolve(config) } : {}),
		CROSS_CONTAINER_OPTS: [env.CROSS_CONTAINER_OPTS, ...opts.map(quote)].filter(
			Boolean,
		).join(' '),
	};
}

function prepare(
	script: string,
	args: readonly string[],
	context: PreparationContext,
): RuntimePreparation {
	validateConfig([], context.env, context.settings);
	validateArgs(args);
	const helper = context.resolve(rustScript);
	const engine = context.resolve(crossEngineTool(context.env));
	const container = `actions-shell-cross-${randomUUID()}`;
	const env = containerEnv({
		...context.env,
		CROSS_CONTAINER_ENGINE: engine.executable,
	}, container);
	const dir = mkdtempSync(path.join(os.tmpdir(), 'actions-shell-cross-'));
	const cleanup = () => {
		if (context.settings.keep) return;
		rmSync(dir, { recursive: true, force: true });
	};
	try {
		const source = path.join(dir, 'script.rs');
		copyFileSync(script, source);
		return {
			path: path.join(dir, 'Cargo.toml'),
			stages: [{
				executable: helper.executable,
				args: /* dprint-ignore */ [
					...helper.extraArgs,
					'--package',
					'--pkg-path', dir,
					'--base-path', process.cwd(),
					source,
				],
				stdout: 'ignore',
			}],
			env,
			teardown: (interrupted) =>
				reconcileContainer(engine.executable, container, env, interrupted),
			cleanup,
		};
	} catch (error) {
		try {
			cleanup();
		} catch (cleanupError) {
			process.stderr.write(
				`actions-shell: could not remove Cross package ${dir}: ${
					String(cleanupError)
				}\n`,
			);
		}
		throw error;
	}
}

export const cross: RuntimeAdapter = {
	name: 'cross',
	title: 'Rust (cross)',
	command: 'cross',
	input: { kind: 'file', description: 'temporary Cargo package (rust-script)' },
	platforms: ['linux'],
	exampleArgs: ['--target', 'aarch64-unknown-linux-gnu'],
	args: crossArgs,
	requirements,
	check: validateConfig,
	prepare,
	install:
		'dtolnay/rust-toolchain + taiki-e/install-action (cross, rust-script) + Docker or Podman',
	notes:
		'Runs inline Rust on an explicit --target using Cross. Linux hosts with a local container engine. '
		+ 'Accepts rust-script statements and embedded Cargo manifests. Other environment variables use Cross passthrough.',
};
