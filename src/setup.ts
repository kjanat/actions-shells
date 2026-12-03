#!/usr/bin/env node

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

import { runActionsShellCli } from '#actions-shell-cli';
import { fileURLToPath } from 'node:url';

await runActionsShellCli({
	commandLineArguments: ['setup-github-action', ...process.argv.slice(2)],
	cliEntryPath: fileURLToPath(
		import.meta.resolve('@kjanat/actions-shells/cli'),
	),
});
