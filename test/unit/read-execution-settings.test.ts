import {
	readExecutionSettings,
	readExecutionSettingsKeepingTheValidationError,
	splitShellWords,
} from '#commands/read-execution-settings';
import { defaultExecutionSettings } from '#execution-settings';
import { resolveRuntime } from '#registry';
import { describe, expect, it } from 'vitest';

const cargoScript = resolveRuntime('cargo-script');
if (!cargoScript) throw new Error('cargo-script runtime is missing');

describe('readExecutionSettings', () => {
	it('reads command and argument overrides for each tool', async () => {
		const settings = await readExecutionSettings([cargoScript], {
			ACTIONS_SHELL_CARGO_SCRIPT_COMMAND: '/x/cargo',
			ACTIONS_SHELL_CARGO_SCRIPT_ARGS: '--config "a b" -q',
		});
		expect(settings.tools['cargo-script']).toEqual({
			command: '/x/cargo',
			args: ['--config', 'a b', '-q'],
		});
	});

	it('leaves the defaults when nothing is set or a command is blank', async () => {
		expect(await readExecutionSettings([cargoScript], {})).toEqual({
			debug: false,
			keep: false,
			tools: { 'cargo-script': { command: undefined, args: [] } },
		});
		const blank = await readExecutionSettings([cargoScript], {
			ACTIONS_SHELL_CARGO_SCRIPT_COMMAND: '  ',
		});
		expect(blank.tools['cargo-script']?.command).toBeUndefined();
	});

	it('reads debug and keep switches', async () => {
		const settings = await readExecutionSettings([], {
			ACTIONS_SHELL_DEBUG: '1',
			ACTIONS_SHELL_KEEP: 'true',
		});
		expect(settings).toMatchObject({ debug: true, keep: true });
	});

	it('rejects a debug switch that is not a boolean', async () => {
		await expect(
			readExecutionSettings([], { ACTIONS_SHELL_DEBUG: 'banana' }),
		).rejects.toThrow(
			"Invalid boolean value 'banana' from env ACTIONS_SHELL_DEBUG",
		);
	});

	it('rejects arguments with an unterminated quote', async () => {
		await expect(
			readExecutionSettings([cargoScript], {
				ACTIONS_SHELL_CARGO_SCRIPT_ARGS: '--config "a b',
			}),
		).rejects.toThrow('Unterminated " quote in: --config "a b');
	});
});

describe('readExecutionSettingsKeepingTheValidationError', () => {
	it('returns the settings when the environment is valid', async () => {
		expect(
			await readExecutionSettingsKeepingTheValidationError([], {
				ACTIONS_SHELL_KEEP: 'yes',
			}),
		).toEqual({
			kind: 'valid',
			settings: { debug: false, keep: true, tools: {} },
		});
	});

	it('keeps the validation error and falls back to the defaults', async () => {
		const result = await readExecutionSettingsKeepingTheValidationError([], {
			ACTIONS_SHELL_KEEP: 'banana',
		});
		expect(result).toMatchObject({
			kind: 'invalid',
			settings: defaultExecutionSettings,
			validationError: {
				code: 'TYPE_MISMATCH',
				exitCode: 2,
				suggest: 'Set ACTIONS_SHELL_KEEP to true/false, 1/0, or yes/no',
			},
		});
	});

	it('rethrows errors that are not validation errors', async () => {
		const failToRead = () => {
			throw new RangeError('environment unavailable');
		};
		const environmentThatFailsToRead = new Proxy<NodeJS.ProcessEnv>(
			{},
			{
				get: failToRead,
				has: failToRead,
				ownKeys: failToRead,
				getOwnPropertyDescriptor: failToRead,
			},
		);
		await expect(
			readExecutionSettingsKeepingTheValidationError(
				[],
				environmentThatFailsToRead,
			),
		).rejects.toThrow(RangeError);
	});
});

describe('splitShellWords', () => {
	it('splits on whitespace and honours quotes', () => {
		expect(splitShellWords('a  b\tc')).toEqual(['a', 'b', 'c']);
		expect(splitShellWords(`--x "hello world" 'it''s' ""`)).toEqual([
			'--x',
			'hello world',
			'its',
			'',
		]);
		expect(splitShellWords('')).toEqual([]);
	});

	it('rejects an unterminated quote', () => {
		expect(() => splitShellWords(`--x 'open`)).toThrow(
			"Unterminated ' quote in: --x 'open",
		);
	});
});
