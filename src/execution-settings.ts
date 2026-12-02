import type { RuntimeTool } from '#types';

export interface ToolOverride {
	readonly command: string | undefined;
	readonly args: readonly string[];
}

export interface ExecutionSettings {
	readonly debug: boolean;
	readonly keep: boolean;
	readonly tools: Readonly<Record<string, ToolOverride>>;
}

export const defaultExecutionSettings: ExecutionSettings = {
	debug: false,
	keep: false,
	tools: {},
};

export interface ToolInvocation {
	readonly command: string;
	readonly extraArgs: string[];
}

export function toolInvocation(
	tool: RuntimeTool,
	settings: ExecutionSettings,
): ToolInvocation {
	const override = settings.tools[tool.name];
	return {
		command: override?.command ?? tool.command,
		extraArgs: [...(override?.args ?? [])],
	};
}
