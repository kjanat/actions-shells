import { visualStudioArgs } from '#runtimes/visual-studio';
import { describe, expect, it } from 'vitest';

describe('Visual Studio architectures', () => {
	it.each([
		['x64', 'x64'],
		['arm64', 'arm64'],
		['ia32', 'x86'],
	])('uses the runner architecture %s for host and target', (runner, expected) => {
		expect(visualStudioArgs([], runner)).toEqual({ host: expected, target: expected });
	});

	it('selects host and target independently and accepts both flag forms', () => {
		expect(visualStudioArgs(['--host-arch=AMD64', '--arch', 'aarch64'], 'arm64')).toEqual({
			host: 'x64',
			target: 'arm64',
		});
		expect(visualStudioArgs(['--host-arch', 'x86'], 'x64')).toEqual({ host: 'x86', target: 'x86' });
	});

	it.each([
		[['--arch'], '--arch expects'],
		[['--arch', 'wasm32'], '--arch expects'],
		[['--host-arch', 'arm'], '--host-arch expects'],
		[['--other'], 'unknown Visual Studio option'],
	])('rejects invalid arguments %j', (args, message) => {
		expect(() => visualStudioArgs(args)).toThrow(message);
	});
});
