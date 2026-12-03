import { setFailed } from '#actions';
import {
	reportAllRuntimeReadiness,
	reportRuntimeReadiness,
} from '#commands/doctor';
import type { ExecutionSettings } from '#execution-settings';
import { installActionsShellShims } from '#install-actions-shell';
import { command, flag } from 'dreamcli';

// Becomes a regex `.split()` delimiter with https://github.com/kjanat/dreamcli/issues/344.
export const splitCommaOrSpaceSeparatedRuntimeNames = (
	runtimeNameListText: string,
): string[] => runtimeNameListText.split(/[\s,]+/).filter(Boolean);

const runtimeNameList = flag.custom((raw: unknown): string[] => {
	if (typeof raw !== 'string') {
		throw new Error('Expected a comma- or space-separated list of runtimes');
	}
	return splitCommaOrSpaceSeparatedRuntimeNames(raw);
});

export const setupGitHubActionCommand = (
	cliEntryPath: string,
	settings: ExecutionSettings,
) =>
	command('setup-github-action')
		.description(
			'Install the actions-shell shims and report runtime readiness for the GitHub Action',
		)
		.hidden()
		.flag('doctor', flag.boolean().env().describe('Print the doctor report'))
		.flag(
			'runtimes',
			runtimeNameList.env().required().describe('Runtimes that must be ready'),
		)
		.action(({ flags, out }) => {
			if (installActionsShellShims(cliEntryPath) === 'failed') {
				out.setExitCode(1);
				return;
			}
			if (!flags.doctor) return;
			if (flags.runtimes.length === 0) {
				reportAllRuntimeReadiness(out, settings);
				return;
			}
			const notReady = flags.runtimes.filter((id) =>
				reportRuntimeReadiness(id, out, settings) === 'not-ready'
			);
			if (notReady.length > 0) {
				setFailed(`runtimes not ready: ${notReady.join(', ')}`);
				out.setExitCode(1);
			}
		});
