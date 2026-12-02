import {
	readExecutionSettings,
	splitShellWords,
} from '#commands/read-execution-settings';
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
});
