import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const npm = 'https://registry.npmjs.org';
const github = 'https://npm.pkg.github.com';

/** @param {string} version */
function semver(version) {
	const match =
		/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
			.exec(version);
	if (!match) throw new Error(`Invalid registry version: ${version}`);
	return [match[1], match[2], match[3], ...(match[4]?.split('.') ?? [])];
}

/** @param {string} current @param {string} target */
function isNewer(current, target) {
	const a = semver(current);
	const b = semver(target);
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		const x = a[i];
		const y = b[i];
		if (x === y) continue;
		if (x === undefined || y === undefined) {
			return (x === undefined) === (i === 3);
		}
		const numericX = /^\d+$/.test(x);
		const numericY = /^\d+$/.test(y);
		if (numericX && numericY) return BigInt(x) > BigInt(y);
		if (numericX !== numericY) return numericY;
		return x > y;
	}
	return false;
}

/**
 * @typedef {{versions: Record<string, {dist?: {integrity?: string}}>, 'dist-tags'?: Record<string, string>}} Packument
 * @param {Packument | null} metadata
 * @param {{ name: string, version: string, integrity: string, channel: string, registry: string }} target
 */
export function publicationState(
	metadata,
	{ name, version, integrity, channel, registry },
) {
	if (metadata === null) return { archive: 'missing-package', tag: 'missing' };
	const published = metadata.versions[version];
	if (published && published.dist?.integrity !== integrity) {
		throw new Error(
			`The ${registry} archive for ${name}@${version} differs from the release archive`,
		);
	}
	const tagged = metadata['dist-tags']?.[channel];
	const tag = tagged === version
		? 'current'
		: !tagged
		? 'missing'
		: isNewer(tagged, version)
		? 'newer'
		: 'older';
	return { archive: published ? 'published' : 'missing-version', tag };
}

/** @param {Parameters<typeof publicationState>[1]} target @param {string} [token] */
async function readPublication(target, token) {
	const response = await fetch(
		`${target.registry}/${encodeURIComponent(target.name)}`,
		{
			headers: {
				accept: 'application/vnd.npm.install-v1+json',
				...(token ? { authorization: `Bearer ${token}` } : {}),
			},
			cache: 'no-store',
			signal: AbortSignal.timeout(15_000),
		},
	);
	if (response.status === 404) {
		await response.body?.cancel();
		return publicationState(null, target);
	}
	if (!response.ok) {
		throw new Error(
			`Could not check the ${target.registry} publication for ${target.name} (HTTP ${response.status})`,
		);
	}
	return publicationState(
		/** @type {Packument} */ (await response.json()),
		target,
	);
}

/**
 * @param {Parameters<typeof publicationState>[1]} target
 * @param {() => Promise<ReturnType<typeof publicationState>>} read
 * @param {() => void} moveTag
 * @param {() => Promise<void>} wait
 * @param {boolean} [repair]
 */
export async function reconcilePublication(
	target,
	read,
	moveTag,
	wait,
	repair = true,
) {
	const state = await read();
	if (state.tag === 'newer') {
		throw new Error(
			`Refusing to move ${target.name} ${target.channel} backwards on ${target.registry}`,
		);
	}
	if (state.archive !== 'published' || state.tag === 'current') {
		return state.archive;
	}
	if (!repair) return 'repair-tag';
	moveTag();
	for (let i = 0; i < 4; i++) {
		if (i > 0) await wait();
		const after = await read();
		if (after.archive === 'published' && after.tag === 'current') {
			return 'published';
		}
		if (after.tag === 'newer') break;
	}
	throw new Error(
		`Could not verify ${target.name}@${target.version} as ${target.channel} on ${target.registry}`,
	);
}

export async function checkPackagePublications() {
	const { version, channel, packages, GITHUB_OUTPUT, GITHUB_PACKAGES_TOKEN } =
		process.env;
	if (
		!version || !channel || !packages || !GITHUB_OUTPUT
		|| !GITHUB_PACKAGES_TOKEN
	) {
		throw new Error('Missing publication settings');
	}
	const registryVersion = version.split('+', 1)[0] ?? '';
	semver(registryVersion);
	const pkgs = JSON.parse(packages);
	if (
		!Array.isArray(pkgs) || pkgs.length !== 2
		|| pkgs[0]?.name !== '@kjanat/actions-shells'
		|| pkgs[1]?.name !== 'actions-shells'
	) {
		throw new Error(
			'Expected the scoped and unscoped Actions Shells npm packages in dependency order',
		);
	}
	for (const { name, version: packedVersion, integrity } of pkgs) {
		if (
			packedVersion !== registryVersion || typeof integrity !== 'string'
			|| integrity.length === 0
		) {
			throw new Error(
				`Invalid packed version or integrity for ${name}@${registryVersion}`,
			);
		}
	}
	const targets = [
		{ key: 'scoped', pkg: pkgs[0], registry: npm },
		{ key: 'unscoped', pkg: pkgs[1], registry: npm },
		{
			key: 'github_packages',
			pkg: pkgs[0],
			registry: github,
			token: GITHUB_PACKAGES_TOKEN,
		},
	].map(({ pkg, registry, token, key }) => {
		const target = {
			name: pkg.name,
			integrity: pkg.integrity,
			registry,
			channel,
			version: registryVersion,
		};
		const read = () => readPublication(target, token);
		const moveTag = () => {
			const args = [
				'dist-tag',
				'add',
				`${target.name}@${registryVersion}`,
				channel,
				`--registry=${registry}`,
			];
			try {
				if (token) {
					execFileSync('npm', args, {
						stdio: 'inherit',
						env: {
							...process.env,
							'npm_config_//npm.pkg.github.com/:_authToken': token,
						},
					});
				} else {
					execFileSync('pnpm', ['dlx', 'npm@11.21.0', ...args], {
						stdio: 'inherit',
					});
				}
			} catch {
				throw new Error(
					`Could not restore ${channel} for ${target.name} on ${registry}`
						+ (token
							? ''
							: '; check that this workflow’s npm trusted publisher allows npm dist-tag'),
				);
			}
		};
		const wait =
			() => /** @type {Promise<void>} */ (new Promise((resolve) =>
				setTimeout(resolve, 2_000)
			));
		return {
			key,
			reconcile: (/** @type {boolean} */ repair) =>
				reconcilePublication(target, read, moveTag, wait, repair),
		};
	});
	const states = await Promise.all(
		targets.map(({ reconcile }) => reconcile(false)),
	);
	for (const [i, { key, reconcile }] of targets.entries()) {
		const state = states[i] === 'repair-tag'
			? await reconcile(true)
			: states[i];
		appendFileSync(GITHUB_OUTPUT, `${key}=${state}\n`);
	}
}

if (
	process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
) await checkPackagePublications();
