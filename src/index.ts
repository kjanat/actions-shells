/*!
 * actions-shells
 *
 * @author Kaj Kowalski
 * @license MIT
 *
 * @gitRef $Format:%H$
 * @commitDate $Format:%cI$
 *
 * @see https://github.com/kjanat/actions-shells
 */

export type { ExecutionSettings, ToolOverride } from '#execution-settings';
export { defaultExecutionSettings } from '#execution-settings';
export { resolveRuntime } from '#registry';
export type { RunOptions } from '#run';
export { runScript, RuntimeNotFoundError } from '#run';
export type { RuntimeAdapter } from '#types';
