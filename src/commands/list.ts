import type { ExecutionSettings } from '#execution-settings';
import { aliasesFor, allRuntimes } from '#registry';
import type { Colors } from 'dreamcli';
import { command } from 'dreamcli';

function listText(c: Colors, settings: ExecutionSettings): string {
	const rows = allRuntimes().map((a) => {
		const al = aliasesFor(a.name, process.env, settings);
		return [a.name, a.title, a.command, al.length ? al.join(', ') : ''];
	});
	const widths = [0, 1, 2].map((i) =>
		Math.max(...rows.map((r) => r[i]?.length ?? 0))
	);
	return rows
		.map(
			(r) =>
				`${c.cyan((r[0] ?? '').padEnd(widths[0] ?? 0))}  ${
					(r[1] ?? '').padEnd(widths[1] ?? 0)
				}  ${(r[2] ?? '').padEnd(widths[2] ?? 0)}${
					r[3] ? c.dim(`  aliases: ${r[3]}`) : ''
				}`,
		)
		.join('\n');
}

export const listRuntimesCommand = (settings: ExecutionSettings) =>
	command('list')
		.description('List runtimes and aliases')
		.action(({ out }) => {
			if (out.jsonMode) {
				out.json(
					allRuntimes().map((a) => ({
						name: a.name,
						title: a.title,
						command: a.command,
						aliases: aliasesFor(a.name, process.env, settings),
					})),
				);
				return;
			}
			out.log(listText(out.color, settings));
		});
