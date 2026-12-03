import path from 'node:path';

export interface SpawnPlan {
	file: string;
	args: string[];
	env: NodeJS.ProcessEnv;
	/** Pass through to child_process options. */
	windowsVerbatimArguments: boolean;
}

/** Node cannot spawn a .cmd/.bat directly. Use a single cmd parse with delayed expansion disabled. */
export function planSpawn(
	file: string,
	args: readonly string[],
	env = process.env,
): SpawnPlan {
	const extension = path.extname(file).toLowerCase();
	if (
		process.platform === 'win32'
		&& (extension === '.cmd' || extension === '.bat')
	) {
		return planWindowsBatch(file, args, env);
	}
	return { file, args: [...args], env, windowsVerbatimArguments: false };
}

export function planWindowsBatch(
	file: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv,
): SpawnPlan {
	const childEnv = { ...env };
	for (const key of Object.keys(childEnv)) {
		if (/^ACTIONS_SHELL_BATCH_ARG_\d+$/i.test(key)) delete childEnv[key];
	}
	const tokens = [file, ...args].map((value, index) => {
		if (/["\r\n\0]/.test(value)) {
			throw new Error(
				'actions-shell: Windows batch paths and arguments cannot contain double quotes, line breaks or NUL.',
			);
		}
		if (value === '') return '""';
		const key = `ACTIONS_SHELL_BATCH_ARG_${index}`;
		const quoted = index === 0 || /[\s&|<>()^,;=]/.test(value);
		// Quote cmd metacharacters and preserve trailing backslashes when a .cmd forwards %* to an executable.
		childEnv[key] = quoted && index > 0 ? value.replace(/\\+$/, '$&$&') : value;
		return quoted ? `"%${key}%"` : `%${key}%`;
	});
	return {
		file: env.ComSpec || process.env.ComSpec || 'cmd.exe',
		args: ['/d', '/s', '/v:off', '/c', `"${tokens.join(' ')}"`],
		env: childEnv,
		windowsVerbatimArguments: true,
	};
}
