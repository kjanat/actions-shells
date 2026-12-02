import {
	exampleArgumentsPrefix,
	resolveRuntimeOrFail,
} from '#commands/runtime-command-helpers';
import { describeInput } from '#doctor';
import type { ExecutionSettings } from '#execution-settings';
import { aliasesFor, envKey } from '#registry';
import { arg, command } from 'dreamcli';

export const describeRuntimeCommand = (settings: ExecutionSettings) =>
	command('describe')
		.description('Show how a runtime is invoked')
		.arg('runtime', arg.string().describe('Runtime id or alias'))
		.action(({ args, out }) => {
			const adapter = resolveRuntimeOrFail(args.runtime, settings);
			const { input, extension } = describeInput(adapter);
			const key = envKey(adapter.name);
			const example = adapter.args('{0}', adapter.exampleArgs ?? []).join(' ');
			const { jsonMode, json, color: c, log } = out;
			if (jsonMode) {
				json({
					runtime: adapter.name,
					title: adapter.title,
					aliases: aliasesFor(adapter.name, process.env, settings),
					command: adapter.command,
					fallbackCommands: adapter.fallbackCommands ?? [],
					input,
					extension: adapter.input.kind === 'file'
						? (adapter.input.extension ?? null)
						: null,
					invocation: `${adapter.command} ${example}`,
					env: {
						command: `ACTIONS_SHELL_${key}_COMMAND`,
						args: `ACTIONS_SHELL_${key}_ARGS`,
					},
					install: adapter.install ?? null,
					notes: adapter.notes ?? null,
				});
				return;
			}

			const lines = [
				`${c.bold('runtime:')}            ${c.cyan(adapter.name)}`,
				`${c.bold('title:')}              ${adapter.title}`,
				`${c.bold('aliases:')}            ${
					aliasesFor(adapter.name, process.env, settings).join(', ') || 'none'
				}`,
				`${c.bold('command:')}            ${adapter.command}${
					adapter.fallbackCommands?.length
						? ` (fallbacks: ${adapter.fallbackCommands.join(', ')})`
						: ''
				}`,
				`${c.bold('input:')}              ${input}`,
				`${c.bold('extension required:')} ${extension}`,
				`${c.bold('invocation:')}         ${adapter.command} ${example}`,
				`${
					c.bold('workflow:')
				}           shell: actions-shell ${adapter.name} ${
					exampleArgumentsPrefix(adapter)
				}{0}`,
				`${
					c.bold('env overrides:')
				}      ACTIONS_SHELL_${key}_COMMAND, ACTIONS_SHELL_${key}_ARGS`,
			];
			if (adapter.install) {
				lines.push(`${c.bold('install:')}            ${adapter.install}`);
			}
			if (adapter.notes) {
				lines.push(`${c.bold('notes:')}              ${adapter.notes}`);
			}
			log(lines.join('\n'));
		});
