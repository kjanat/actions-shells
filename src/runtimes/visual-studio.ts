import type { ExecutionSettings } from '#execution-settings';
import { pwsh } from '#runtimes/pwsh';
import type {
	PreparationContext,
	RuntimeAdapter,
	RuntimePreparation,
} from '#types';
import { which } from '#which';
import { command, flag, parse } from 'dreamcli';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdtempSync, openSync, rmSync, unlinkSync } from 'node:fs';
import path from 'node:path';

type Host = 'x86' | 'x64' | 'arm64';
type Target = Host | 'arm';
const cmdFlags = ['/d', '/s', '/v:off', '/c'];
const install =
	'Visual Studio or Visual Studio Build Tools with the Desktop development with C++ workload';

function parseArch(value: string | undefined): Target | undefined {
	switch (value?.toLowerCase()) {
		case 'x86':
		case 'ia32':
			return 'x86';
		case 'x64':
		case 'amd64':
			return 'x64';
		case 'arm64':
		case 'aarch64':
			return 'arm64';
		case 'arm':
			return 'arm';
	}
}

const architectureFlag = (
	name: string,
	accepted: string,
	parseAccepted: (value: string | undefined) => Target | undefined,
) =>
	flag.custom((raw: unknown): Target => {
		const parsed = parseAccepted(typeof raw === 'string' ? raw : undefined);
		if (!parsed) throw new Error(`--${name} expects ${accepted}.`);
		return parsed;
	});

const visualStudioArchitectureOptions = command('visual-studio')
	.flag('arch', architectureFlag('arch', 'x86, x64, arm, or arm64', parseArch))
	.flag(
		'host-arch',
		architectureFlag('host-arch', 'x86, x64, or arm64', (value) => {
			const parsed = parseArch(value);
			return parsed === 'arm' ? undefined : parsed;
		}),
	);

function isTarget(value: unknown): value is Target {
	return value === 'x86' || value === 'x64' || value === 'arm64'
		|| value === 'arm';
}

function isHost(value: unknown): value is Host {
	return isTarget(value) && value !== 'arm';
}

export function visualStudioArgs(
	args: readonly string[],
	arch: string = process.arch,
): { host: Host; target: Target } {
	const native = parseArch(arch);
	const { flags } = parse(visualStudioArchitectureOptions.schema, args, {
		caseParity: false,
	});
	const requestedHost = flags['host-arch'];
	const requestedTarget = flags['arch'];
	const host = isHost(requestedHost)
		? requestedHost
		: native && native !== 'arm'
		? native
		: 'x86';
	return { host, target: isTarget(requestedTarget) ? requestedTarget : host };
}

function visualStudioEnvironment(
	args: readonly string[],
	env: NodeJS.ProcessEnv,
	settings: ExecutionSettings,
): NodeJS.ProcessEnv {
	const { host, target } = visualStudioArgs(args);
	const installer = ['ProgramFiles(x86)', 'ProgramFiles']
		.map((key) => env[key])
		.filter((root): root is string => Boolean(root))
		.map((root) =>
			path.join(root, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
		)
		.find((candidate) => which(candidate, env));
	const vswhere = installer ?? which('vswhere.exe', env);
	if (!vswhere) {
		throw new Error(
			`actions-shell: vswhere.exe was not found. Install ${install}.`,
		);
	}

	const component = (arch: Target) => {
		const suffix = arch === 'arm64'
			? 'ARM64'
			: arch === 'arm'
			? 'ARM'
			: 'x86.x64';
		return `Microsoft.VisualStudio.Component.VC.Tools.${suffix}`;
	};
	const components = [
		...new Set([
			component(target),
			...(host === 'arm64' ? [component(host)] : []),
		]),
	];
	const discovery = spawnSync(vswhere, /* dprint-ignore */ [
		'-latest',
		'-products', '*',
		'-requires', ...components,
		'-utf8',
		'-property', 'installationPath',
	], { encoding: 'utf8', env, timeout: 10_000, windowsHide: true });
	if (discovery.status !== 0) {
		throw new Error(
			`actions-shell: vswhere failed: ${
				discovery.error?.message ?? discovery.stderr.trim()
			}`,
		);
	}
	const root = discovery.stdout.trim();
	const devCmd = path.join(root, 'Common7', 'Tools', 'VsDevCmd.bat');
	if (!root || !which(devCmd, env)) {
		throw new Error(
			`actions-shell: no Visual Studio installation with MSVC tools for ${host} → ${target} was found. Install ${install} and the target's MSVC component.`,
		);
	}

	// Expand the paths in cmd once, inside quotes, with delayed expansion disabled.
	// A separate process captures the complete environment, including Unicode and multiline values.
	const line =
		`""%ACTIONS_SHELL_VSDEV_CMD%" -no_logo -host_arch=${host} -arch=${target} 1>&2 && "%ACTIONS_SHELL_VS_NODE%" -p "JSON.stringify(process.env)""`;
	const initialized = spawnSync(env.ComSpec ?? 'cmd.exe', [...cmdFlags, line], {
		env: {
			...env,
			ACTIONS_SHELL_VSDEV_CMD: devCmd,
			ACTIONS_SHELL_VS_NODE: process.execPath,
		},
		encoding: 'utf8',
		timeout: 60_000,
		windowsHide: true,
		windowsVerbatimArguments: true,
	});
	if (initialized.status !== 0) {
		const detail = initialized.error?.message ?? initialized.stderr.trim();
		throw new Error(
			`actions-shell: VsDevCmd.bat failed for ${host} → ${target} (exit ${
				initialized.status ?? 'unknown'
			}).${detail ? `\n${detail}` : ''}`,
		);
	}
	if (settings.debug) {
		process.stderr.write(initialized.stderr);
	}

	const result = parseDeveloperEnvironment(initialized.stdout);
	delete result.ACTIONS_SHELL_VSDEV_CMD;
	delete result.ACTIONS_SHELL_VS_NODE;
	if (
		parseArch(result.VSCMD_ARG_HOST_ARCH) !== host
		|| parseArch(result.VSCMD_ARG_TGT_ARCH) !== target
		|| !result.VCToolsInstallDir || !which('cl.exe', result)
		|| !which('link.exe', result)
	) {
		throw new Error(
			`actions-shell: VsDevCmd.bat did not initialize MSVC for ${host} → ${target}.`,
		);
	}
	return result;
}

export function parseDeveloperEnvironment(output: string): NodeJS.ProcessEnv {
	try {
		const env: unknown = JSON.parse(output);
		if (
			env && typeof env === 'object' && !Array.isArray(env)
			&& Object.values(env).every(value => typeof value === 'string')
		) {
			return env as NodeJS.ProcessEnv;
		}
	} catch {
		// Captured output can include secrets; keep it out of the diagnostic.
	}
	throw new Error(
		'actions-shell: VsDevCmd.bat returned an invalid environment.',
	);
}

function writableTempCandidate(candidate: string): boolean {
	const probe = path.join(candidate, `.actions-shell-probe-${randomUUID()}`);
	try {
		const fd = openSync(probe, 'wx');
		try {
			closeSync(fd);
		} finally {
			unlinkSync(probe);
		}
		return true;
	} catch {
		return false;
	}
}

export function chooseWorkspaceTemp(
	env: NodeJS.ProcessEnv,
): { path: string; owned: boolean } | undefined {
	const workspace = env.GITHUB_WORKSPACE;
	if (!workspace || !path.isAbsolute(workspace)) return;
	const drive = path.parse(path.normalize(workspace)).root.toLowerCase();
	const configured = env.TMPDIR?.replace(/^\/([a-z])(?:\/|$)/i, '$1:/');
	const candidate = [configured, env.RUNNER_TEMP]
		.filter((dir): dir is string => Boolean(dir))
		.map((dir) => path.normalize(dir))
		.find((dir) =>
			path.parse(dir).root.toLowerCase() === drive && writableTempCandidate(dir)
		);
	return candidate
		? { path: candidate, owned: false }
		: {
			path: mkdtempSync(path.join(workspace, '.actions-shell-temp-')),
			owned: true,
		};
}

function prepare(
	script: string,
	args: readonly string[],
	{ env, settings }: PreparationContext,
): RuntimePreparation {
	const initialized = visualStudioEnvironment(args, env, settings);
	const temp = chooseWorkspaceTemp(env);
	if (temp) {
		// Windows environment names are case-insensitive, but Node's plain env object is not.
		for (const key of Object.keys(initialized)) {
			if (/^(temp|tmp|tmpdir)$/i.test(key)) delete initialized[key];
		}
		Object.assign(initialized, {
			TEMP: temp.path,
			TMP: temp.path,
			TMPDIR: temp.path,
		});
	}
	return {
		path: script,
		env: initialized,
		stages: [],
		cleanup() {
			if (temp?.owned) rmSync(temp.path, { recursive: true, force: true });
		},
	};
}

const common = {
	platforms: ['win32'],
	envArgsAsRuntimeArgs: true,
	skipEnvArgsInVersionProbe: true,
	exampleArgs: ['--arch', 'x64'],
	check: visualStudioEnvironment,
} satisfies Partial<RuntimeAdapter>;

export const vsPwsh: RuntimeAdapter = {
	...pwsh,
	...common,
	name: 'vs-pwsh',
	aliases: ['msvc', 'msvs'],
	title: 'Visual Studio Developer PowerShell',
	args: (script) => pwsh.args(script, []),
	prepare,
	install: `${install}, and ${pwsh.install}`,
	notes:
		'Initializes MSVC via VsDevCmd.bat. Use --arch and --host-arch to select the toolchain. Unhandled native failures stop the step.',
};

export const vsCmd: RuntimeAdapter = {
	...common,
	name: 'vs-cmd',
	title: 'Visual Studio Developer Command Prompt',
	command: 'cmd.exe',
	input: { kind: 'file', extension: '.cmd' },
	windowsVerbatimArguments: true,
	versionArgs: ['/d', '/c', 'ver'],
	args: () => [...cmdFlags, '""%ACTIONS_SHELL_VS_STEP%""'],
	prepare: (script, args, context) => {
		const preparation = prepare(script, args, context);
		preparation.env.ACTIONS_SHELL_VS_STEP = path.resolve(script);
		return preparation;
	},
	install,
	notes:
		'Initializes MSVC via VsDevCmd.bat. Use --arch and --host-arch to select the toolchain. Uses normal batch error handling.',
};
