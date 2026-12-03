# Changelog

Changes are grouped by release, newest first. Release dates use UTC.

## [$Format:%h$] - $Format:%cI$

### Added

- Run the CLI from npm as `npx actions-shells`.
- Run scripts programmatically with the Node.js API exported by `@kjanat/actions-shells`.
  - Pass command and argument overrides, `debug` and `keep` to `runScript` through its `settings` option; the API does not read `ACTIONS_SHELL_*` environment variables.

### Changed

- **Breaking:** The Action runs a single `action.mjs` bundle. Releases ship `action.mjs` in place of `cli.mjs` and `setup.mjs`, and the `cli` output and `ACTIONS_SHELL_CLI` point at `action.mjs`.
- **Breaking:** The npm packages ship their files under `dist/` and expose `.`, `./cli` and `./package.json` through `exports`. Imports of `@kjanat/actions-shells/cli.mjs` or `@kjanat/actions-shells/setup.mjs` stop resolving.
- **Breaking:** `actions-shell` without a command and `setup-actions-shells` install the shims and require `INPUT_RUNTIMES` or `--runtimes`. Without either, they exit with code 2 and install nothing. Pass `--runtimes ''` to install without readiness checks.
- **Breaking:** `ACTIONS_SHELL_DEBUG`, `ACTIONS_SHELL_KEEP` and the `doctor` input accept `true`/`false`, `1`/`0` and `yes`/`no`. Any other value stops the command with exit code 2 before the script runs.
- **Breaking:** An `ACTIONS_SHELL_<RUNTIME>_ARGS` value with an unterminated quote stops the command with exit code 2 before the script runs.

### Fixed

- Stop with an error when the step file's sibling with the runtime's extension already exists, instead of overwriting that file and deleting it after the step.

## [0.3.0] - 2026-12-01

### Added

- Run Windows steps in Visual Studio Developer PowerShell (`msvc`, `vs-pwsh`) or Developer Command Prompt (`vs-cmd`). The shells discover Visual Studio or Build Tools, support MSVC host and target selection, and use the workspace drive for temporary files on GitHub Actions. (#25)
- Run Windows steps with `actions-shell msys2 {0}` using the environment selected by `setup-msys2`. (#23)

### Fixed

- Preserve supported Windows batch arguments and reject arguments with embedded double quotes, line breaks, or NUL characters with a clear error. (#28)
- Clean up Windows runtime processes and Cross containers on cancellation. Bound the time spent on Cross engine cleanup. (#28)
- Keep `actions-shell doctor` reporting healthy runtimes when another runtime's version probe fails. (#28)

## [0.2.1] - 2026-11-14

### Changed

- Build the package tarball with `pnpm pack` and publish the same archive to npmjs.org and GitHub Packages.
- Publish to npm through trusted publisher.

### Fixed

- Align the source package version and README installation examples with 0.2.1.

## [0.2.0] - 2026-11-14

### Added

- Run inline Rust for another target with `actions-shell cross --target <triple> {0}` on Linux. Cross uses Docker or Podman and accepts rust-script dependency manifests. The adapter checks prerequisites, mounts the workspace and GitHub command files, and removes its container when interrupted. (#5)
- Run Bash through `actions-shell bash {0}` with `errexit`, `nounset`, and `pipefail` enabled. Caller flags such as `+u` can relax individual defaults; normal conditional error handling still works. (#12)
- Run PowerShell 7.4 or newer through `actions-shell pwsh {0}` with profiles disabled and terminating error defaults. PowerShell errors and failed native commands stop the step; explicit exit codes and native failure statuses reach the workflow. (#13)
- Select an installed Python minor version with `actions-shell py3.11 {0}` or `actions-shell python3.11 {0}`. Candidates are checked before execution, and a missing version produces an error instead of running a different interpreter. (#14)
- Run Python through uv with `actions-shell uv {0}`, `uv-python`, or a versioned selector such as `uv-python3.11`. Support inline PEP 723 dependencies, uv-managed Python downloads, and options such as `--python`, `--with`, and `--no-project`. (#15)
- Provide a guide for each of the 21 runtimes, with workflow examples, prerequisites, aliases, flag handling, and runtime-specific constraints. (#17)
- Publish `@kjanat/actions-shells` to both npmjs.org and GitHub Packages through Beepboop-managed releases. (#11)

### Changed

- Upgrade the CLI to DreamCLI 5 while keeping the distributed CLI and setup scripts self-contained.
- Link Action distribution commits to their source commit and previous distribution commit. Release tags retain their source history; `v0` and `v0.2` track the stable release, with checks against moving aliases backwards.
- Use `pnpm/setup` for pnpm and Node installation, test the distributed Action on Node 24, and run Linux CI and releases on Ubuntu 26.04.

### Fixed

- Preserve Cross arguments on both sides of `--`, placing the generated `--manifest-path` before the separator. Arguments intended for the program no longer interfere with target selection.
- Disable .NET build servers for inline C# execution, avoiding the compiler-server connection warning seen on Windows.
- Keep Rust dependency manifests outside statement wrappers in examples, and specify an edition in Cargo script examples to avoid compiler warnings.
- Explain C# project discovery and use `--file` in its guide so an existing project in the working directory does not replace the inline script.
- Correct the runtime guides' Cargo flag and nightly-toolchain guidance, Deno permission restrictions, Node module detection, and temporary-file retention behavior.
- Allow shell profile integration tests up to 120 seconds for subprocess execution, matching the suite timeout and accommodating slow initial PowerShell startup.
- Isolate the Cross argument test from installed Rust tools, and report failed releases without trying to parse skipped credential outputs or submit an empty package digest.

## [0.1.0] - 2026-09-05

Initial release.

### Added

- Run inline workflow scripts with `actions-shell <runtime> [args...] {0}`, including job-wide default shells.
- Support 17 runtimes: Node.js, Deno, Bun, rust-script, Cargo script, Go, Kotlin, Swift, C#, F#, Python, Ruby, Perl, PHP, Lua, Julia, and R.
- Provide short runtime names including `rust`, `js`, `ts`, `cs`, `fs`, `kt`, `rb`, `pl`, `jl`, and `py`.
- Install executable shims on Linux, macOS, and Windows through the setup Action, with optional `doctor` checks for selected runtimes.
- List available adapters, describe their invocation and prerequisites, and check installed tools with `list`, `describe`, and `doctor`. Support JSON and quiet output for these commands, plus version information and shell completions.
- Override runtime commands and arguments with `ACTIONS_SHELL_<RUNTIME>_COMMAND` and `ACTIONS_SHELL_<RUNTIME>_ARGS`. Inspect execution with `ACTIONS_SHELL_DEBUG`, or retain generated files with `ACTIONS_SHELL_KEEP`.
- Prepare language-specific file extensions for extensionless GitHub step files, preserve the source contents, clean up generated files, and propagate runtime exit statuses.
- Distribute standalone `cli.mjs` and `setup.mjs` bundles, the setup Action, SHA-256 checksums, and build-provenance attestations.

### Fixed

- Launch Windows `.cmd` and `.bat` runtime commands through `cmd.exe`.
- Accept Windows CRLF line endings when writing GitHub runner environment and output files.

[$Format:%h$]: https://github.com/kjanat/actions-shells/commit/$Format:%H$
[0.3.0]: https://github.com/kjanat/actions-shells/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/kjanat/actions-shells/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/kjanat/actions-shells/releases/tag/v0.2.0
[0.1.0]: https://github.com/kjanat/actions-shells/releases/tag/v0.1.0
