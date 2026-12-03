import { spawnSync } from 'node:child_process';
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const publishActionScript = path.resolve(
	import.meta.dirname,
	'../../scripts/publish-action.sh',
);

let dir: string;
let sourceRepository: string;
let releaseDirectory: string;
let githubOutput: string;

function git(...args: string[]): string {
	const result = spawnSync('git', args, {
		cwd: sourceRepository,
		encoding: 'utf8',
	});
	if (result.status !== 0) {
		throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
	}
	return result.stdout.trim();
}

function publishAction(version: string) {
	return spawnSync('bash', [publishActionScript, releaseDirectory], {
		cwd: sourceRepository,
		encoding: 'utf8',
		env: {
			...process.env,
			version,
			prerelease: 'false',
			GITHUB_OUTPUT: githubOutput,
			GIT_AUTHOR_NAME: 'test',
			GIT_AUTHOR_EMAIL: 'test@example.invalid',
			GIT_COMMITTER_NAME: 'test',
			GIT_COMMITTER_EMAIL: 'test@example.invalid',
		},
	});
}

beforeEach(() => {
	dir = mkdtempSync(path.join(os.tmpdir(), 'actions-shell-publish-'));
	const origin = path.join(dir, 'origin.git');
	sourceRepository = path.join(dir, 'source');
	releaseDirectory = path.join(dir, 'release');
	githubOutput = path.join(dir, 'github_output');
	mkdirSync(sourceRepository);
	mkdirSync(releaseDirectory);
	writeFileSync(githubOutput, '');
	spawnSync('git', ['init', '--quiet', '--bare', origin]);
	git('init', '--quiet', '--initial-branch=master');
	writeFileSync(path.join(sourceRepository, 'source.txt'), 'source');
	git('add', 'source.txt');
	git(
		'-c',
		'user.name=test',
		'-c',
		'user.email=test@example.invalid',
		'commit',
		'--quiet',
		'-m',
		'source',
	);
	git('remote', 'add', 'origin', origin);
	git('push', '--quiet', 'origin', 'master');
	writeFileSync(path.join(releaseDirectory, 'action.mjs'), 'first build');
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(process.platform === 'win32')('publish-action.sh', () => {
	it('accepts a rerun whose version tag already holds the same build', () => {
		const first = publishAction('1.2.3');
		expect(first.status, first.stderr).toBe(0);
		const publishedCommit = git('ls-remote', 'origin', 'refs/tags/v1.2.3^{}')
			.split('\t')[0];

		const rerun = publishAction('1.2.3');
		expect(rerun.status, rerun.stderr).toBe(0);
		expect(rerun.stdout).toContain('v1.2.3 already holds this build');
		expect(readFileSync(githubOutput, 'utf8').trim().split('\n')).toEqual([
			`commit=${publishedCommit}`,
			`commit=${publishedCommit}`,
		]);
	});

	it('rejects a rerun whose version tag holds a different build', () => {
		expect(publishAction('1.2.3').status).toBe(0);
		writeFileSync(path.join(releaseDirectory, 'action.mjs'), 'second build');

		const rerun = publishAction('1.2.3');
		expect(rerun.status).toBe(1);
		expect(rerun.stderr).toContain(
			'v1.2.3 already exists with a different build or source',
		);
	});
});
