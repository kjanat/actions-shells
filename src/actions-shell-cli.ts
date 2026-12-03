import { describeRuntimeCommand } from '#commands/describe';
import { doctorCommand } from '#commands/doctor';
import { listRuntimesCommand } from '#commands/list';
import {
	readExecutionSettingsKeepingTheValidationError,
	reportInvalidExecutionSettingsBeforeParsingPlugin,
} from '#commands/read-execution-settings';
import {
	passRuntimeFlagsThroughToTheRuntimePlugin,
	runRuntimeScriptCommand,
} from '#commands/run-runtime-script';
import {
	setupGitHubActionCommand,
	splitCommaOrSpaceSeparatedRuntimeNames,
} from '#commands/setup-github-action';
import pkg from '#pkg' with { type: 'json' };
import { aliasesFor, allRuntimes, resolveRuntime } from '#registry';
import type { RuntimeAdapter } from '#types';
import { cli, resolveRenderContext } from 'dreamcli';
import { createNodeAdapter } from 'dreamcli/runtime';

export interface ActionsShellCliInvocation {
	readonly commandLineArguments: readonly string[];
	readonly cliEntryPath: string;
}

export async function runActionsShellCli(
	{ commandLineArguments, cliEntryPath }: ActionsShellCliInvocation,
) {
	const runtimeAdaptersByCommandName = new Map<string, RuntimeAdapter>(
		allRuntimes().map((adapter) => [adapter.name, adapter]),
	);
	// Becomes a command resolver with https://github.com/kjanat/dreamcli/issues/341.
	const [selector = ''] = commandLineArguments;
	const versionedRuntime = runtimeAdaptersByCommandName.has(selector)
		? undefined
		: resolveRuntime(selector);
	if (
		versionedRuntime && !runtimeAdaptersByCommandName.has(versionedRuntime.name)
	) {
		runtimeAdaptersByCommandName.set(selector, versionedRuntime);
	}
	// Becomes pattern env bindings with https://github.com/kjanat/dreamcli/issues/346.
	const runtimesNamedByTheArgumentsOrTheActionRuntimesInput = [
		...commandLineArguments.flatMap((argument) => argument.split('=')),
		process.env['INPUT_RUNTIMES'] ?? '',
	]
		.flatMap(splitCommaOrSpaceSeparatedRuntimeNames)
		.flatMap((runtimeName) => resolveRuntime(runtimeName) ?? []);
	const runtimes = [
		...runtimeAdaptersByCommandName.values(),
		...runtimesNamedByTheArgumentsOrTheActionRuntimesInput,
	];
	const executionSettings =
		await readExecutionSettingsKeepingTheValidationError([
			...runtimes,
			...runtimes.flatMap((adapter) =>
				adapter.requirements?.(process.env) ?? []
			),
		]);
	const { settings } = executionSettings;

	const { color } = resolveRenderContext(commandLineArguments, {
		isTTY: process.stdout.isTTY === true,
		env: process.env,
	});

	let app = cli('actions-shell')
		.manifest(pkg).links().completions({ as: 'flag' })
		.description(`More shells for ${color.underline(color.dim('run:'))}`)
		.envPrefix('INPUT_')
		.default(setupGitHubActionCommand(cliEntryPath, settings), { route: true })
		.plugin(
			passRuntimeFlagsThroughToTheRuntimePlugin(runtimeAdaptersByCommandName),
		)
		.command(listRuntimesCommand(settings))
		.command(describeRuntimeCommand(settings))
		.command(doctorCommand(settings));
	if (executionSettings.kind === 'invalid') {
		app = app.plugin(
			reportInvalidExecutionSettingsBeforeParsingPlugin(
				executionSettings.validationError,
			),
		);
	}

	for (const [name, adapter] of runtimeAdaptersByCommandName) {
		app = app.command(
			aliasesFor(name, process.env, settings).reduce(
				(runtimeCommand, alias) => runtimeCommand.alias(alias),
				runRuntimeScriptCommand(name, adapter, settings),
			),
		);
	}

	await app.run({
		adapter: {
			...createNodeAdapter(),
			argv: [...process.argv.slice(0, 2), ...commandLineArguments],
		},
	});
}
