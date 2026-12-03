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

await runActionsShellCli({
	commandLineArguments: process.argv.slice(2),
	cliEntryPath: import.meta.filename,
});
