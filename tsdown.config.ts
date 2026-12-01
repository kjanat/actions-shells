import pkg from '#pkg' with { type: 'json' };
import { packageRepositoryUrl } from 'dreamcli/config';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env } from 'node:process';
import { defineConfig } from 'tsdown';

const version = env.ACTIONS_SHELL_VERSION ?? pkg.version;
const commitSha = env.GITHUB_SHA ?? spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
const buildDate = new Date().toISOString();

const banner = `\
/**
  * actions-shells ${version}
  * @author ${pkg.author}
  * @license ${pkg.license}
  *
  * @gitRef ${commitSha}
  * @buildDate ${buildDate}
  *
  * @see ${packageRepositoryUrl(pkg)}
  */`;

const common = {
	outDir: import.meta.dirname,
	clean: false,
	target: 'node24',
	define: { 'process.env.ACTIONS_SHELL_VERSION_PLACEHOLDER': JSON.stringify(version) },
	banner: { js: banner },
	minify: true,
	outputOptions: { codeSplitting: false },
} satisfies import('tsdown').UserConfig;

const packageExports = { bin: false, inlinedDependencies: false };

function emitUnscopedPackage() {
	const outDir = join(import.meta.dirname, 'dist/actions-shells');
	const packageVersion = pkg.version.replace(/\+.*$/, '');
	const manifest = {
		name: 'actions-shells',
		version: packageVersion,
		description: pkg.description,
		repository: pkg.repository,
		license: pkg.license,
		type: pkg.type,
		bin: 'actions-shells.mjs',
		files: ['/actions-shells.mjs'],
		dependencies: { [pkg.name]: packageVersion },
		engines: pkg.engines,
		publishConfig: pkg.publishConfig,
	};

	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
	writeFileSync(join(outDir, 'actions-shells.mjs'), `#!/usr/bin/env node\nimport '${pkg.name}/cli';\n`, { mode: 0o755 });
	copyFileSync(join(import.meta.dirname, 'LICENSE'), join(outDir, 'LICENSE'));
	const readme = readFileSync(join(import.meta.dirname, 'README.md'), 'utf8')
		.replace(`https://img.shields.io/npm/v/${pkg.name}?`, `https://img.shields.io/npm/v/${manifest.name}?`)
		.replace(`https://npm.im/${pkg.name})`, `https://npm.im/${manifest.name})`);
	writeFileSync(join(outDir, 'README.md'), readme);
}

export default defineConfig([
	{ ...common, entry: { index: 'src/index.ts' }, dts: true, exports: packageExports },
	{ ...common, entry: { cli: 'src/cli.ts' }, exports: packageExports, hooks: { 'build:done': emitUnscopedPackage } },
	{ ...common, entry: { setup: 'src/setup.ts' } },
]);
