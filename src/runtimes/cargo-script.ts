import type { RuntimeAdapter } from '#types';

export const cargoScript: RuntimeAdapter = {
	name: 'cargo-script',
	title: 'Rust (cargo -Zscript)',
	command: 'cargo',
	input: { kind: 'file', extension: '.rs' },
	args: (path, userArgs) => ['+nightly', '-Zscript', ...userArgs, path],
	versionArgs: ['+nightly', '--version'],
	install: 'dtolnay/rust-toolchain@nightly',
	notes:
		"Cargo's built-in script support is nightly-only as of Cargo 1.98. Scripts require `fn main()`.",
};
