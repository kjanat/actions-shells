import { applyEnvOverrides } from '#registry';
import { resolveCommand } from '#run';
import { planSpawn } from '#spawn-args';
import type { RuntimeAdapter, RuntimeTool } from '#types';
import { spawnSync } from 'node:child_process';

export type DoctorStatus =
	| 'ready'
	| 'missing'
	| 'version-check-failed'
	| 'prerequisite-check-failed'
	| 'unsupported-platform';

export interface DoctorReport {
	runtime: string;
	command: string;
	resolved: string | undefined;
	input: string;
	extension: string;
	version: string | undefined;
	status: DoctorStatus;
	requirements?: DoctorReport[];
	detail?: string;
}

export function describeInput(adapter: RuntimeAdapter): { input: string; extension: string } {
	if (adapter.input.kind === 'stdin') return { input: 'stdin', extension: 'n/a' };
	return {
		input: adapter.input.description
			?? (adapter.input.extension ? `temporary ${adapter.input.extension} file` : 'file'),
		extension: adapter.input.extension ?? 'none',
	};
}

export function doctor(
	adapter: RuntimeAdapter,
	env: NodeJS.ProcessEnv = process.env,
): DoctorReport {
	const report = probe(adapter, env, describeInput(adapter));
	if (adapter.platforms && !adapter.platforms.includes(process.platform)) {
		return { ...report, status: 'unsupported-platform' };
	}
	if (report.status !== 'ready') return report;
	try {
		if (adapter.check) adapter.check(applyEnvOverrides(adapter, env).extraArgs, env);
	} catch (error) {
		return {
			...report,
			status: 'prerequisite-check-failed',
			detail: error instanceof Error ? error.message : String(error),
		};
	}
	if (!adapter.requirements) return report;
	const requirements = adapter.requirements(env).map((tool) => probe(tool, env));
	return {
		...report,
		requirements,
		status: requirements.every((r) => r.status === 'ready') ? 'ready' : 'prerequisite-check-failed',
	};
}

function probe(
	adapter: RuntimeTool,
	env: NodeJS.ProcessEnv,
	input = { input: 'n/a', extension: 'n/a' },
): DoctorReport {
	const { command, resolved, extraArgs } = resolveCommand(adapter, env);
	const base = { runtime: adapter.name, command, resolved, ...input };
	if (!resolved) return { ...base, version: undefined, status: 'missing' };

	const versionArgs = adapter.versionArgs ?? ['--version'];
	const args = adapter.envArgsAsRuntimeArgs ? [...versionArgs, ...extraArgs] : [...extraArgs, ...versionArgs];
	const plan = planSpawn(resolved, args);
	const probe = spawnSync(plan.file, plan.args, {
		encoding: 'utf8',
		env,
		timeout: 60_000,
		windowsHide: true,
		windowsVerbatimArguments: plan.windowsVerbatimArguments,
	});
	const text = `${probe.stdout ?? ''}\n${probe.stderr ?? ''}`.trim();
	const firstLine = text.split(/\r?\n/)
		.find((l) => l.trim() !== '')?.trim();
	if (probe.status !== 0 || !firstLine) return { ...base, version: firstLine, status: 'version-check-failed' };
	return { ...base, version: firstLine, status: 'ready' };
}

export function formatReport(r: DoctorReport): string {
	const rows: Array<[string, string]> = [
		['runtime', r.runtime],
		['command', r.resolved ?? `${r.command} (not found on PATH)`],
		['input', r.input],
		['extension required', r.extension],
		['version', r.version ?? 'unknown'],
		['status', r.status],
	];
	if (r.detail) rows.push(['details', r.detail]);
	const width = Math.max(...rows.map(([k]) => k.length)) + 1;
	const text = rows.map(([k, v]) => `${`${k}:`.padEnd(width + 1)}${v}`).join('\n');
	const requirements = r.requirements?.map((tool) =>
		`  ${tool.runtime}: ${tool.status} (${tool.resolved ?? tool.command})`
	).join('\n');
	return requirements ? `${text}\nrequirements:\n${requirements}` : text;
}
