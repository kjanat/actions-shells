import { exampleArgumentsPrefix } from '#commands/runtime-command-helpers';
import type { ExecutionSettings } from '#execution-settings';
import { runScript, RuntimeNotFoundError } from '#run';
import type { RuntimeAdapter } from '#types';
import { arg, CLIError, command, plugin } from 'dreamcli';

const runtimeArguments = arg.string().variadic().describe(
	'Runtime arguments, script path last',
);

export const runRuntimeScriptCommand = (
	name: string,
	adapter: RuntimeAdapter,
	settings: ExecutionSettings,
) =>
	command(name)
		.description(adapter.title)
		.arg('args', runtimeArguments)
		.example(
			(m) => `shell: ${m.name} ${name} ${exampleArgumentsPrefix(adapter)}{0}`,
			'GitHub Actions step',
		)
		.example(
			(m) => `${m.name} ${name} ${exampleArgumentsPrefix(adapter)}./script`,
			'Anywhere else',
		)
		.action(async ({ args, out }) => {
			const scriptPath = args.args.at(-1);
			if (!scriptPath) {
				throw new CLIError(
					`usage: actions-shell ${name} [runtime-args...] <file>`,
					{
						code: 'MISSING_SCRIPT',
						exitCode: 2,
					},
				);
			}
			try {
				out.setExitCode(
					await runScript({
						adapter,
						scriptPath,
						userArgs: args.args.slice(0, -1),
						settings,
					}),
				);
			} catch (e) {
				if (e instanceof RuntimeNotFoundError) {
					throw new CLIError(e.message, {
						code: 'RUNTIME_NOT_FOUND',
						exitCode: 127,
						cause: e,
					});
				}
				throw e;
			}
		});

// Becomes a passthrough variadic argument with https://github.com/kjanat/dreamcli/issues/345.
export const passRuntimeFlagsThroughToTheRuntimePlugin = (
	runtimeAdaptersByCommandName: ReadonlyMap<string, RuntimeAdapter>,
) =>
	plugin({
		transformArgv: ({ command: selected, argv }) => {
			const adapter = runtimeAdaptersByCommandName.get(selected.name);
			const scriptPath = argv.at(-1);
			if (!adapter || !scriptPath || scriptPath.startsWith('-')) return;
			return {
				argv: [
					'--',
					...(adapter.name === 'cross'
						? argv
						: argv.filter((token) => token !== '--')),
				],
			};
		},
	}, 'pass runtime flags through to the runtime');
