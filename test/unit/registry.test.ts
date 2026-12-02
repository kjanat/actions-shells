import type { ExecutionSettings } from '#execution-settings';
import { defaultExecutionSettings } from '#execution-settings';
import {
	aliasesFor,
	allRuntimes,
	envKey,
	resolveRuntime,
	runtimeNames,
} from '#registry';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('registry', () => {
	it('has unique runtime names that are valid identifiers', () => {
		const names = runtimeNames();
		expect(new Set(names).size).toBe(names.length);
		for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9-]*$/);
	});

	it('gives every alias to one runtime and never shadows a runtime name', () => {
		const names = new Set(runtimeNames());
		const aliases = allRuntimes().flatMap((adapter) => adapter.aliases ?? []);
		expect(new Set(aliases).size).toBe(aliases.length);
		for (const alias of aliases) {
			expect(names.has(alias), `alias ${alias} shadows a runtime`).toBe(false);
		}
	});

	it('resolves canonical names, aliases, and mixed case', () => {
		expect(resolveRuntime('rust-script')?.name).toBe('rust-script');
		expect(resolveRuntime('rust')?.name).toBe('rust-script');
		expect(resolveRuntime('Go')?.name).toBe('go');
		expect(resolveRuntime('golang')?.name).toBe('go');
		expect(resolveRuntime('msvc')?.name).toBe('vs-pwsh');
		expect(resolveRuntime('msvs')?.name).toBe('vs-pwsh');
		expect(resolveRuntime('nope')).toBeUndefined();
	});

	it('lists aliases per runtime', () => {
		expect(aliasesFor('rust-script')).toEqual(['rust']);
		expect(aliasesFor('go')).toEqual(['golang']);
	});

	it('uses Deno for TypeScript aliases unless only Bun is available', () => {
		const env = { PATH: '', Path: '' };
		const installed = (...tools: string[]): ExecutionSettings => ({
			...defaultExecutionSettings,
			tools: Object.fromEntries(
				tools.map((tool) => [tool, { command: process.execPath, args: [] }]),
			),
		});
		const bunOnly = installed('bun');
		const both = installed('bun', 'deno');
		for (
			const [settings, expected] of [
				[defaultExecutionSettings, 'deno'],
				[bunOnly, 'bun'],
				[both, 'deno'],
			] as const
		) {
			expect(resolveRuntime('ts', env, settings)?.name).toBe(expected);
			expect(resolveRuntime('TypeScript', env, settings)?.name).toBe(expected);
			expect(aliasesFor(expected, env, settings)).toEqual(['ts', 'typescript']);
			expect(aliasesFor(expected === 'deno' ? 'bun' : 'deno', env, settings))
				.toEqual([]);
		}
		expect(resolveRuntime('deno', env, bunOnly)?.name).toBe('deno');
		expect(resolveRuntime('bun', env, both)?.name).toBe('bun');
	});

	it('resolves Python minor selectors without accepting partial or malformed versions', () => {
		for (const id of ['py3.11', 'python3.11', 'Py3.11']) {
			expect(resolveRuntime(id)?.name).toBe('python3.11');
		}
		for (const id of ['py3', 'py3.', 'py3.11.2', 'py3.011', 'py3.11x']) {
			expect(resolveRuntime(id)).toBeUndefined();
		}
		expect(resolveRuntime('py3.11')?.requiredVersion?.test('Python 3.110.1'))
			.toBe(false);
	});

	it('resolves both uv Python minor selectors to the same runtime', () => {
		for (const id of ['uv-python3.11', 'uv-py3.11', 'UV-PY3.11']) {
			const adapter = resolveRuntime(id);
			expect(adapter?.name).toBe('uv-python3.11');
			expect(adapter?.args('step.py', [])).toEqual([
				'run',
				'--python',
				'3.11',
				'step.py',
			]);
		}
		for (const id of [
			'uv-py3',
			'uv-py3.',
			'uv-py3.11.2',
			'uv-py3.011',
			'uv-py3.11x',
		]) {
			expect(resolveRuntime(id)).toBeUndefined();
		}
	});

	it('places the script path last for every file-based adapter', () => {
		const script = path.resolve('/tmp/script');
		for (const a of allRuntimes()) {
			if (a.input.kind !== 'file' || a.prepare) continue;
			const args = a.compile
				? a.compile(script, ['--flag']).args
				: a.args(script, ['--flag']);
			expect(args.at(-1)).toBe(script);
			expect(args).toContain('--flag');
			expect(args.indexOf('--flag')).toBeLessThan(args.length - 1);
		}
	});

	it('derives env keys', () => {
		expect(envKey('rust-script')).toBe('RUST_SCRIPT');
		expect(envKey('go')).toBe('GO');
	});
});
