import type { ExecutionSettings, ToolOverride } from '#execution-settings';
import { defaultExecutionSettings } from '#execution-settings';
import { envKey } from '#registry';
import type { RuntimeTool } from '#types';
import type { CLIError } from 'dreamcli';
import { flag, isCLIError, plugin, readFlags } from 'dreamcli';

const executionSettingsEnvPrefix = 'ACTIONS_SHELL_';

// Becomes `.split({ env: 'shell' })` with https://github.com/kjanat/dreamcli/issues/340.
export function splitShellWords(input: string): string[] {
	const words: string[] = [];
	let word = '';
	let quote: '"' | "'" | null = null;
	let started = false;
	for (const character of input) {
		if (quote) {
			if (character === quote) quote = null;
			else word += character;
		} else if (character === '"' || character === "'") {
			quote = character;
			started = true;
		} else if (/\s/.test(character)) {
			if (started || word) words.push(word);
			word = '';
			started = false;
		} else {
			word += character;
		}
	}
	if (quote) throw new Error(`Unterminated ${quote} quote in: ${input}`);
	if (started || word) words.push(word);
	return words;
}

const shellWords = flag.custom((raw: unknown): string[] => {
	if (typeof raw !== 'string') {
		throw new Error('Expected shell words, such as --flag "two words"');
	}
	return splitShellWords(raw);
});

async function readToolOverride(
	tool: RuntimeTool,
	env: NodeJS.ProcessEnv,
): Promise<ToolOverride> {
	const key = envKey(tool.name);
	const { command, args } = await readFlags(
		{
			command: flag.string().env(`${key}_COMMAND`),
			args: shellWords.env(`${key}_ARGS`),
		},
		{ argv: [], env, envPrefix: executionSettingsEnvPrefix },
	);
	return { command: command?.trim() || undefined, args: args ?? [] };
}

// Becomes CLI-wide flags with pattern env bindings with https://github.com/kjanat/dreamcli/issues/346.
export async function readExecutionSettings(
	tools: readonly RuntimeTool[],
	env: NodeJS.ProcessEnv = process.env,
): Promise<ExecutionSettings> {
	const { debug, keep } = await readFlags(
		{ debug: flag.boolean().env('DEBUG'), keep: flag.boolean().env('KEEP') },
		{ argv: [], env, envPrefix: executionSettingsEnvPrefix },
	);
	const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
	const overrides = await Promise.all(
		[...toolsByName.values()].map(async (tool) =>
			[tool.name, await readToolOverride(tool, env)] as const
		),
	);
	return { debug, keep, tools: Object.fromEntries(overrides) };
}

export type ExecutionSettingsFromTheEnvironment =
	| { readonly kind: 'valid'; readonly settings: ExecutionSettings }
	| {
		readonly kind: 'invalid';
		readonly settings: ExecutionSettings;
		readonly validationError: CLIError;
	};

export async function readExecutionSettingsKeepingTheValidationError(
	tools: readonly RuntimeTool[],
	env: NodeJS.ProcessEnv = process.env,
): Promise<ExecutionSettingsFromTheEnvironment> {
	try {
		return { kind: 'valid', settings: await readExecutionSettings(tools, env) };
	} catch (error) {
		if (!isCLIError(error)) throw error;
		return {
			kind: 'invalid',
			settings: defaultExecutionSettings,
			validationError: error,
		};
	}
}

export const reportInvalidExecutionSettingsBeforeParsingPlugin = (
	validationError: CLIError,
) =>
	plugin({
		beforeParse: () => {
			throw validationError;
		},
	}, 'report invalid execution settings');
