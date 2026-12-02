import type { ExecutionSettings } from '#execution-settings';
import { resolveRuntime } from '#registry';
import type { RuntimeAdapter } from '#types';
import { CLIError } from 'dreamcli';

export function resolveRuntimeOrFail(
	id: string,
	settings: ExecutionSettings,
): RuntimeAdapter {
	const adapter = resolveRuntime(id, process.env, settings);
	if (!adapter) {
		throw new CLIError(`unknown runtime "${id}"`, {
			code: 'UNKNOWN_RUNTIME',
			exitCode: 2,
			suggest: `run 'actions-shell list' to see the available runtimes`,
		});
	}
	return adapter;
}

export const exampleArgumentsPrefix = (adapter: RuntimeAdapter): string =>
	adapter.exampleArgs?.length ? `${adapter.exampleArgs.join(' ')} ` : '';
