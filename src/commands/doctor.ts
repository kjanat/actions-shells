import { resolveRuntimeOrFail } from '#commands/runtime-command-helpers';
import { doctor, formatReport } from '#doctor';
import type { ExecutionSettings } from '#execution-settings';
import { allRuntimes } from '#registry';
import type { Out } from 'dreamcli';
import { arg, command } from 'dreamcli';

export type RuntimeReadiness = 'ready' | 'not-ready';

export function reportRuntimeReadiness(
	id: string,
	out: Out,
	settings: ExecutionSettings,
): RuntimeReadiness {
	const adapter = resolveRuntimeOrFail(id, settings);
	const report = doctor(adapter, process.env, settings);
	if (out.jsonMode) out.json(report);
	else out.log(formatReport(report, out.color));
	if (report.status === 'ready') return 'ready';
	if (process.env.GITHUB_ACTIONS === 'true') {
		out.log(
			`::warning title=actions-shell::runtime ${adapter.name} is ${report.status} (${report.command})`,
		);
	}
	return 'not-ready';
}

export function reportAllRuntimeReadiness(
	out: Out,
	settings: ExecutionSettings,
): void {
	const reports = allRuntimes().map((adapter) =>
		doctor(adapter, process.env, settings)
	);
	const ready = reports.filter((report) => report.status === 'ready').length;
	if (out.jsonMode) {
		out.json({ ready, total: reports.length, runtimes: reports });
		return;
	}
	out.log(
		reports.map((report) => formatReport(report, out.color)).join('\n\n'),
	);
	const summary = `${ready}/${reports.length} runtimes ready`;
	out.log(
		`\n${
			ready === reports.length
				? out.color.green(summary)
				: out.color.yellow(summary)
		}`,
	);
}

export const doctorCommand = (settings: ExecutionSettings) =>
	command('doctor')
		.description('Report whether runtimes are ready on this machine')
		.arg(
			'runtime',
			arg.string().optional().describe('Runtime id or alias; all when omitted'),
		)
		.action(({ args, out }) => {
			if (!args.runtime) {
				reportAllRuntimeReadiness(out, settings);
				return;
			}
			if (reportRuntimeReadiness(args.runtime, out, settings) === 'not-ready') {
				out.setExitCode(1);
			}
		});
