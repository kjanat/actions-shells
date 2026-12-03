import type { ExecutionSettings } from '#execution-settings';
import { defaultExecutionSettings, toolInvocation } from '#execution-settings';
import type { PreparedSource } from '#prepare';
import { cleanupSource, prepareSource } from '#prepare';
import { planSpawn } from '#spawn-args';
import type {
	RuntimeAdapter,
	RuntimePreparation,
	RuntimeTool,
	Stage,
} from '#types';
import { which } from '#which';
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, openSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export class RuntimeNotFoundError extends Error {
	constructor(
		readonly adapter: RuntimeTool,
		readonly command: string,
		runtime = adapter.name,
	) {
		super(
			`actions-shell: runtime "${runtime}" needs \`${command}\` on PATH, but ${
				adapter.requiredVersion
					? 'no compatible version was found'
					: 'it was not found'
			}.`
				+ (adapter.install
					? `\n  hint: install it with ${adapter.install}`
					: '')
				+ `\n  hint: run \`actions-shell doctor ${runtime}\` for details`,
		);
	}
}

export interface RunOptions {
	adapter: RuntimeAdapter;
	scriptPath: string;
	userArgs: readonly string[];
	env?: NodeJS.ProcessEnv;
	settings?: ExecutionSettings;
	signal?: AbortSignal;
}

export function buildVersionArgs(
	tool: RuntimeTool,
	extraArgs: readonly string[],
): string[] {
	const versionArgs = tool.versionArgs ?? ['--version'];
	if (tool.skipEnvArgsInVersionProbe) return [...versionArgs];
	return tool.envArgsAsRuntimeArgs
		? [...versionArgs, ...extraArgs]
		: [...extraArgs, ...versionArgs];
}

/** Resolve the executable for an adapter, honouring overrides and fallbacks. */
export function resolveCommand(
	adapter: RuntimeTool,
	env: NodeJS.ProcessEnv = process.env,
	settings: ExecutionSettings = defaultExecutionSettings,
): { command: string; resolved: string | undefined; extraArgs: string[] } {
	const { command, extraArgs } = toolInvocation(adapter, settings);
	const names = command === adapter.command
		? [command, ...(adapter.fallbackCommands ?? [])]
		: [command];
	for (const name of names) {
		const resolved = which(name, env);
		if (!resolved) continue;
		if (adapter.requiredVersion) {
			const plan = planSpawn(
				resolved,
				buildVersionArgs(adapter, extraArgs),
				env,
			);
			const probe = spawnSync(plan.file, plan.args, {
				env: plan.env,
				encoding: 'utf8',
				timeout: 10_000,
				windowsHide: true,
				windowsVerbatimArguments: plan.windowsVerbatimArguments,
			});
			if (
				probe.status !== 0
				|| !adapter.requiredVersion.test(
					`${probe.stdout ?? ''}\n${probe.stderr ?? ''}`.trim(),
				)
			) {
				continue;
			}
		}
		return { command: name, resolved, extraArgs };
	}
	return { command, resolved: undefined, extraArgs };
}

export interface Invocation {
	/** Optional compile stage, run first; its output becomes `run.executable`. */
	compile?: Stage & { output: string };
	run: Stage;
	prepared: PreparedSource;
	preparation?: RuntimePreparation;
}

/**
 * Build the invocation without starting its subprocesses. Preparation may allocate files.
 * A direct caller owns preparation.cleanup() and cleanupSource(prepared) for the returned invocation.
 */
export function buildInvocation(opts: RunOptions): Invocation {
	const env = opts.env ?? process.env;
	const settings = opts.settings ?? defaultExecutionSettings;
	const { adapter } = opts;
	if (adapter.platforms && !adapter.platforms.includes(process.platform)) {
		throw new Error(
			`actions-shell: ${adapter.name} supports hosts: ${
				adapter.platforms.join(', ')
			}.`,
		);
	}
	const { command, resolved, extraArgs } = resolveCommand(
		adapter,
		env,
		settings,
	);
	if (!resolved) throw new RuntimeNotFoundError(adapter, command);
	const userArgs = adapter.envArgsAsRuntimeArgs
		? [...extraArgs, ...opts.userArgs]
		: opts.userArgs;
	const prefix = adapter.envArgsAsRuntimeArgs ? [] : extraArgs;
	const resolve = (tool: RuntimeTool) => {
		const result = resolveCommand(tool, env, settings);
		if (!result.resolved) {
			throw new RuntimeNotFoundError(tool, result.command, adapter.name);
		}
		return { executable: result.resolved, extraArgs: result.extraArgs };
	};
	for (const tool of adapter.requirements?.(env) ?? []) resolve(tool);
	const prepared = prepareSource(opts.scriptPath, adapter.input);
	if (adapter.prepare) {
		let preparation: RuntimePreparation | undefined;
		try {
			preparation = adapter.prepare(prepared.path, userArgs, {
				env,
				settings,
				resolve,
			});
			return {
				run: {
					executable: resolved,
					args: [...prefix, ...adapter.args(preparation.path, userArgs)],
					...adapter.windowsVerbatimArguments
						&& { windowsVerbatimArguments: true },
				},
				prepared,
				preparation,
			};
		} catch (error) {
			tryCleanup('runtime preparation', () => preparation?.cleanup());
			cleanupSource(prepared, settings.keep);
			throw error;
		}
	}
	try {
		if (adapter.compile) {
			const c = adapter.compile(prepared.path, userArgs);
			return {
				compile: {
					executable: resolved,
					args: [...prefix, ...c.args],
					output: c.output,
				},
				run: {
					executable: c.output,
					args: adapter.args(c.output, []).filter((a) => a !== c.output),
				},
				prepared,
			};
		}
		const args = [...prefix, ...adapter.args(prepared.path, userArgs)];
		return { run: { executable: resolved, args }, prepared };
	} catch (error) {
		cleanupSource(prepared, settings.keep);
		throw error;
	}
}

/** Run the script and resolve with the exit code to use for our own process. */
export async function runScript(opts: RunOptions): Promise<number> {
	const inv = buildInvocation(opts);
	const env = inv.preparation?.env ?? opts.env ?? process.env;
	const { debug, keep } = opts.settings ?? defaultExecutionSettings;
	const controller = new AbortController();
	const onInt = () => controller.abort('SIGINT');
	const onTerm = () => controller.abort('SIGTERM');
	const onBreak = () => controller.abort('SIGBREAK');
	process.on('SIGINT', onInt);
	process.on('SIGTERM', onTerm);
	if (process.platform === 'win32') process.on('SIGBREAK', onBreak);
	opts.signal?.addEventListener('abort', onTerm, { once: true });
	if (opts.signal?.aborted) onTerm();

	let code = 0;
	let ran = false;
	let input: number | undefined;
	const stageOptions = {
		debug,
		env,
		signal: controller.signal,
		group: Boolean(inv.preparation?.teardown),
	};
	try {
		const stages = [
			...(inv.preparation?.stages ?? []),
			...(inv.compile ? [inv.compile] : []),
			inv.run,
		];
		for (const stage of stages) {
			if (controller.signal.aborted) break;
			if (stage === inv.run) {
				if (inv.prepared.useStdin) input = openSync(inv.prepared.original, 'r');
				ran = true;
			}
			code = await spawnStage(stage, {
				...stageOptions,
				stdin: input ?? 'inherit',
			});
			if (code !== 0) break;
		}
	} finally {
		try {
			if (inv.preparation?.teardown && (ran || controller.signal.aborted)) {
				await inv.preparation.teardown(controller.signal.aborted);
			}
		} catch (error) {
			reportCleanup('external resources', error);
		} finally {
			tryCleanup('runtime preparation', () => inv.preparation?.cleanup());
			tryCleanup('prepared source', () => cleanupSource(inv.prepared, keep));
			if (input !== undefined) {
				const fd = input;
				tryCleanup('script input', () => closeSync(fd));
			}
			if (inv.compile && !keep) {
				const { output } = inv.compile;
				tryCleanup('compiled artifact', () => rmSync(output, { force: true }));
			}
			opts.signal?.removeEventListener('abort', onTerm);
			process.off('SIGINT', onInt);
			process.off('SIGTERM', onTerm);
			if (process.platform === 'win32') process.off('SIGBREAK', onBreak);
		}
	}

	return controller.signal.aborted
		? signalExitCode(controller.signal.reason as NodeJS.Signals)
		: code;
}

function reportCleanup(resource: string, error: unknown): void {
	process.stderr.write(
		`actions-shell: could not clean up ${resource}: ${
			error instanceof Error ? error.message : String(error)
		}\n`,
	);
}

function tryCleanup(resource: string, cleanup: () => void): void {
	try {
		cleanup();
	} catch (error) {
		reportCleanup(resource, error);
	}
}

interface SpawnStageOptions {
	debug: boolean;
	env: NodeJS.ProcessEnv;
	stdin: number | 'inherit';
	signal: AbortSignal;
	group: boolean;
}

const terminationGraceMs = 2000;

function spawnStage(stage: Stage, o: SpawnStageOptions): Promise<number> {
	const { executable, args } = stage;
	const plan = planSpawn(executable, args, o.env);
	if (o.debug) {
		process.stderr.write(
			`actions-shell: ${[executable, ...args].map(quote).join(' ')}\n`,
		);
	}
	return new Promise<number>((resolve) => {
		const windows = process.platform === 'win32';
		const group = o.group && !windows;
		const child = spawn(plan.file, plan.args, {
			detached: group,
			stdio: [o.stdin, stage.stdout ?? 'inherit', 'inherit'],
			env: plan.env,
			windowsHide: true,
			windowsVerbatimArguments: stage.windowsVerbatimArguments
				?? plan.windowsVerbatimArguments,
		});
		let escalation: NodeJS.Timeout | undefined;
		let deadline: NodeJS.Timeout | undefined;
		let finished = false;

		const signalChild = (signal: NodeJS.Signals) => {
			try {
				if (group && child.pid) process.kill(-child.pid, signal);
				else child.kill(signal);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
					reportCleanup('child process', error);
				}
			}
		};
		const finish = (code: number) => {
			if (finished) return;
			finished = true;
			clearTimeout(escalation);
			clearTimeout(deadline);
			o.signal.removeEventListener('abort', cancel);
			if (o.signal.aborted && group) signalChild('SIGKILL');
			resolve(
				o.signal.aborted
					? signalExitCode(o.signal.reason as NodeJS.Signals)
					: code,
			);
		};
		const cancel = () => {
			if (windows && child.pid) {
				const system = process.env.SystemRoot ?? 'C:\\Windows';
				const result = spawnSync(
					path.join(system, 'System32', 'taskkill.exe'),
					['/pid', String(child.pid), '/t', '/f'],
					{
						encoding: 'utf8',
						windowsHide: true,
						timeout: 10_000,
					},
				);
				if (result.status !== 0 && child.exitCode === null) {
					reportCleanup(
						'Windows process tree',
						result.error ?? result.stderr.trim(),
					);
					signalChild('SIGKILL');
				}
			} else {
				signalChild(o.signal.reason as NodeJS.Signals);
				escalation = setTimeout(
					() => signalChild('SIGKILL'),
					terminationGraceMs,
				);
			}
			deadline = setTimeout(() => {
				reportCleanup('child process', 'termination did not complete');
				child.unref();
				finish(1);
			}, terminationGraceMs * 2);
		};

		child.on('error', (err) => {
			process.stderr.write(
				`actions-shell: failed to start ${executable}: ${err.message}\n`,
			);
			finish(127);
		});
		child.on('exit', (code, signal) => {
			if (signal && !o.signal.aborted) {
				process.stderr.write(
					`actions-shell: ${executable} terminated by ${signal}\n`,
				);
			}
			finish(signal ? signalExitCode(signal) : code ?? 1);
		});
		o.signal.addEventListener('abort', cancel, { once: true });
		if (o.signal.aborted) cancel();
	});
}

function signalExitCode(signal: NodeJS.Signals): number {
	if (process.platform === 'win32') return 1;
	const num = (os.constants.signals as Record<string, number>)[signal];
	return num ? 128 + num : 1;
}

function quote(arg: string): string {
	return /^[\w./:@=+-]+$/.test(arg) ? arg : JSON.stringify(arg);
}
