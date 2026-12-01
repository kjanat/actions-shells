import pkg from '#pkg' with { type: 'json' };
import { packageRepositoryUrl } from 'dreamcli/config';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function resolveSourceMetadata(root: string) {
	const metadata = existsSync(join(root, '.git'))
		? execFileSync('git', ['log', '-1', '--format=%H%n%cI'], { cwd: root, encoding: 'utf8' })
		: readFileSync(join(root, '.archive-source'), 'utf8');
	const [rev, date] = metadata.trim().split(/\r?\n/);
	if (!rev || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(rev) || !date || Number.isNaN(Date.parse(date))) {
		throw new Error('Could not resolve a Git revision and commit date from the checkout or source archive.');
	}
	return { rev, commitDate: new Date(date).toISOString() };
}

export function createBuildBanner({ rev, commitDate }: ReturnType<typeof resolveSourceMetadata>) {
	return `/**
  * actions-shells ${pkg.version}
  * @author ${pkg.author}
  * @license ${pkg.license}
  *
  * @gitRef ${rev}
  * @commitDate ${commitDate}
  *
  * @see ${packageRepositoryUrl(pkg)}
  */`;
}
