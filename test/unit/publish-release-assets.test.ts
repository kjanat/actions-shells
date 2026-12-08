import { spawnSync } from 'node:child_process';
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(
	import.meta.dirname,
	'../../scripts/publish-release-assets.sh',
);
let dir: string;
const bundle = {
	id: 1,
	name: 'action.mjs',
	state: 'uploaded',
	size: 6,
	bytes: 'bundle',
};
const sums = {
	id: 2,
	name: 'SHA256SUMS',
	state: 'uploaded',
	size: 4,
	bytes: 'sums',
};

function setRelease(assets: (typeof bundle)[], draft = false) {
	writeFileSync(
		join(dir, 'state.json'),
		JSON.stringify({
			release: { id: 10, tag_name: 'v0.4.0', prerelease: false, draft },
			assets,
		}),
	);
}

function run(interrupt = false) {
	return spawnSync('bash', [script, join(dir, 'release')], {
		encoding: 'utf8',
		env: {
			...process.env,
			PATH: `${dir}:${process.env.PATH}`,
			RELEASE_MOCK_DIR: dir,
			INTERRUPT: interrupt ? '1' : '',
			version: '0.4.0',
			prerelease: 'false',
		},
	});
}

const mutations = (): string => readFileSync(join(dir, 'mutations'), 'utf8');

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'actions-shell-release-'));
	mkdirSync(join(dir, 'release'));
	writeFileSync(join(dir, 'release', bundle.name), bundle.bytes);
	writeFileSync(join(dir, 'release', sums.name), sums.bytes);
	writeFileSync(
		join(dir, 'state.json'),
		JSON.stringify({ release: null, assets: [] }),
	);
	writeFileSync(join(dir, 'mutations'), '');
	const mock = join(dir, 'gh');
	writeFileSync(
		mock,
		`#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.RELEASE_MOCK_DIR;
const file = path.join(dir, 'state.json');
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const save = (event) => {
	fs.writeFileSync(file, JSON.stringify(state));
	fs.appendFileSync(path.join(dir, 'mutations'), event + '\\n');
};
const out = (value) => console.log(JSON.stringify(value));
if (args[0] === 'api' && args[1] === '--paginate' && args[2].endsWith('/releases?per_page=100')) {
	out(state.release ? [state.release] : []);
} else if (args[0] === 'api' && args[1] === '--paginate' && args[2].endsWith('/10/assets?per_page=100')) {
	out(state.assets);
} else if (args[0] === 'api' && args[1] === '-H') {
	if (args[2] !== 'Accept: application/octet-stream') process.exit(2);
	process.stdout.write(state.assets.find((asset) => args[3].endsWith('/' + asset.id)).bytes);
} else if (args[0] === 'api' && args[2] === 'DELETE') {
	state.assets = state.assets.filter((asset) => !args[3].endsWith('/' + asset.id));
	save('delete starter');
} else if (args[0] === 'api' && args[2] === 'PATCH') {
	state.release.draft = false;
	save('publish');
} else if (args[0] === 'release' && args[1] === 'create' && args.includes('--draft') && args.includes('--verify-tag')) {
	if (state.release) process.exit(3);
	state.release = { id: 10, tag_name: args[2], prerelease: false, draft: true };
	save('create draft');
} else if (args[0] === 'release' && args[1] === 'upload') {
	for (const file of args.slice(3)) {
		const name = path.basename(file);
		if (state.assets.some((asset) => asset.name === name)) process.exit(4);
		const bytes = fs.readFileSync(file, 'utf8');
		state.assets.push({ id: name === 'action.mjs' ? 1 : 2, name, state: 'uploaded', size: bytes.length, bytes });
		save('upload ' + name);
		if (process.env.INTERRUPT === '1') process.exit(5);
	}
} else {
	console.error('Unexpected gh args:', args);
	process.exit(6);
}
`,
	);
	chmodSync(mock, 0o755);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(process.platform === 'win32')(
	'GitHub Release asset recovery',
	() => {
		it('resumes an interrupted upload and publishes only once both assets match', () => {
			expect(run(true).status).toBe(5);
			expect(mutations()).toBe('create draft\nupload action.mjs\n');
			expect(run().status).toBe(0);
			expect(run().status).toBe(0);
			expect(mutations()).toBe(
				'create draft\nupload action.mjs\nupload SHA256SUMS\npublish\n',
			);
		});

		it.each([[bundle, sums], [sums, bundle]])(
			'fills a missing asset on an existing release',
			(present, missing) => {
				setRelease([present]);
				expect(run().status).toBe(0);
				expect(mutations()).toBe(`upload ${missing.name}\n`);
			},
		);

		it('refuses a corrupt bundle even with identical checksum file', () => {
			setRelease([{ ...bundle, bytes: 'bad' }, sums], true);
			expect(run().stderr).toContain('different bytes for action.mjs');
			expect(mutations()).toBe('');
		});

		it('clears only a zero-byte starter left by a failed upload', () => {
			setRelease(
				[{ ...bundle, size: 0, bytes: '', state: 'starter' }, sums],
				true,
			);
			expect(run().status).toBe(0);
			expect(mutations()).toBe('delete starter\nupload action.mjs\npublish\n');
		});
	},
);
