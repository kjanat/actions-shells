import type { ExecutionSettings } from '#execution-settings';
import { defaultExecutionSettings, toolInvocation } from '#execution-settings';
import { adapters } from '#runtimes';
import { bun } from '#runtimes/bun';
import { deno } from '#runtimes/deno';
import { versionedPython } from '#runtimes/python';
import { versionedUvPython } from '#runtimes/uv-python';
import type { RuntimeAdapter } from '#types';
import { which } from '#which';

const byName = new Map<string, RuntimeAdapter>(
	adapters.map((a) => [a.name, a]),
);
const byAlias = new Map<string, RuntimeAdapter>(
	adapters.flatMap((adapter) =>
		(adapter.aliases ?? []).map((alias) => [alias, adapter] as const)
	),
);
const typescriptAliases = ['ts', 'typescript'];

function typescriptRuntime(
	env: NodeJS.ProcessEnv,
	settings: ExecutionSettings,
): RuntimeAdapter {
	if (which(toolInvocation(deno, settings).command, env)) return deno;
	if (which(toolInvocation(bun, settings).command, env)) return bun;
	return deno;
}

export const runtimeNames = (): string[] => adapters.map((a) => a.name);
export const aliasesFor = (
	name: string,
	env: NodeJS.ProcessEnv = process.env,
	settings: ExecutionSettings = defaultExecutionSettings,
): string[] => {
	const names = [...(byName.get(name)?.aliases ?? [])];
	if (
		(name === deno.name || name === bun.name)
		&& typescriptRuntime(env, settings).name === name
	) {
		names.push(...typescriptAliases);
	}
	return names.sort();
};
export const resolveRuntime = (
	id: string,
	env: NodeJS.ProcessEnv = process.env,
	settings: ExecutionSettings = defaultExecutionSettings,
): RuntimeAdapter | undefined => {
	const key = id.toLowerCase();
	if (typescriptAliases.includes(key)) return typescriptRuntime(env, settings);
	return byName.get(key) ?? byAlias.get(key)
		?? versionedPython(key) ?? versionedUvPython(key);
};
export const allRuntimes = (): readonly RuntimeAdapter[] => adapters;

/** `rust-script` → `RUST_SCRIPT`, used for ACTIONS_SHELL_<ID>_COMMAND / _ARGS. */
export const envKey = (name: string): string =>
	name.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
