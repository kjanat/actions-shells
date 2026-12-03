import { planWindowsBatch } from '#spawn-args';
import { describe, expect, it } from 'vitest';

describe('Windows batch launch', () => {
	it('uses environment-backed tokens for the helper path and each argument', () => {
		const env = { ComSpec: 'cmd.exe', actions_shell_batch_arg_1: 'inherited' };
		const plan = planWindowsBatch(
			'C:\\tools & scripts\\helper.cmd',
			['--flag', 'A&B (notes) %name%!', '', 'a path\\'],
			env,
		);
		expect(plan.file).toBe(env.ComSpec);
		expect(plan.windowsVerbatimArguments).toBe(true);
		expect(plan.args).toEqual([
			'/d',
			'/s',
			'/v:off',
			'/c',
			'""%ACTIONS_SHELL_BATCH_ARG_0%" %ACTIONS_SHELL_BATCH_ARG_1% "%ACTIONS_SHELL_BATCH_ARG_2%" "" "%ACTIONS_SHELL_BATCH_ARG_4%""',
		]);
		expect(plan.env).toEqual({
			ComSpec: env.ComSpec,
			ACTIONS_SHELL_BATCH_ARG_0: 'C:\\tools & scripts\\helper.cmd',
			ACTIONS_SHELL_BATCH_ARG_1: '--flag',
			ACTIONS_SHELL_BATCH_ARG_2: 'A&B (notes) %name%!',
			ACTIONS_SHELL_BATCH_ARG_4: 'a path\\\\',
		});
	});

	it.each(['double " quote', 'line\nbreak', 'null\0byte'])(
		'rejects text cmd cannot represent as one argument',
		value => {
			expect(() => planWindowsBatch('helper.cmd', [value], {})).toThrow(
				'Windows batch paths and arguments',
			);
		},
	);
});
