export function appendScriptPath(
	path: string,
	userArgs: readonly string[],
): string[] {
	return [...userArgs, path];
}
