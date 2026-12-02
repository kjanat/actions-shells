# actions-shells

[![GitHub release](https://img.shields.io/github/v/release/kjanat/actions-shells?logo=github&logoColor=white&label=release&labelColor=181717&color=black)][release]
[![actions-shells on npm](https://img.shields.io/npm/v/actions-shells?logo=npm&label=actions-shells&labelColor=CB3837&color=black)][npm-unscoped]
[![@kjanat/actions-shells on npm](https://img.shields.io/npm/v/@kjanat/actions-shells?logo=npm&label=%40kjanat%2Factions-shells&labelColor=CB3837&color=black)][npm-scoped]

[release]: https://github.com/kjanat/actions-shells/releases/latest
[npm-unscoped]: https://npm.im/actions-shells
[npm-scoped]: https://npm.im/@kjanat/actions-shells

**More shells for `run:`.**

GitHub Actions lets a step pick its interpreter with `shell:`. Out of the box that means bash, pwsh, python, and a few others. This action adds the rest: Rust, Go, Deno, Bun, Kotlin, Swift, C#, F#, Ruby, Perl, PHP, Lua, Julia, R, and MSYS2.

````yaml
jobs:
  test:
    runs-on: ubuntu-latest
    defaults:
      run:
        shell: actions-shell rust-script {0}

    steps:
      - uses: dtolnay/rust-toolchain@stable
      - uses: taiki-e/install-action@v2
        with: { tool: rust-script }

      - uses: kjanat/actions-shells@v0.3.0

      - run: println!("hello, Actions");

      - run: |
          //! ```cargo
          //! [dependencies]
          //! serde_json = "1"
          //! ```
          fn main() {
            let value: serde_json::Value = serde_json::from_str(r#"{"hello":"world"}"#).unwrap();
            println!("{value}");
          }

      - run: |
          use std::process::Command;

          let status = Command::new("cargo").arg("test").status().unwrap();
          std::process::exit(status.code().unwrap_or(1));
````

On a runner with Node.js 24 or 26 and `rust-script` on `PATH`, you can use the npm package as the shell.

```yaml
- shell: npx actions-shells rust-script "{0}"
  run: println!("hello, Actions");
```

## Visual Studio on Windows

```yaml
- uses: kjanat/actions-shells@<release-with-visual-studio-support>
- shell: actions-shell msvc {0}
  run: make '${{ env.MAKE_GOAL }}' WINDOWS_TOOLCHAIN=cl
```

`msvc` runs PowerShell with the Visual Studio C++ build environment. Use `vs-cmd` for batch syntax, or add `--arch arm64` before `{0}` to cross-compile. Both profiles put temporary files on the workspace drive on GitHub Actions. See the [Visual Studio guide](https://github.com/kjanat/actions-shells/blob/master/docs/visual-studio.md).

## How it works

GitHub writes the `run:` body to an extensionless temp file and substitutes its path for `{0}`. `actions-shell <runtime> {0}` turns that file into valid input for the runtime and execs it:

```text
GitHub extensionless temp file
        ↓  (hardlink/copy to a sibling with the right extension, if the runtime needs one)
runtime  ←  correct flags, exit code and signals propagated, temp file cleaned up
```

That is the whole job. `actions-shells` does **not**:

- install runtimes — use your project's tool manager or one of the setup options below;
- rewrite your source — if a runtime needs `fn main()`, you write `fn main()`;
- need any `GITHUB_*` variables — `actions-shell go ./script` works on a laptop too.

## Use as a library

Import the runner from `@kjanat/actions-shells` to run a script from Node.js. `runScript` returns the script's exit code.

```js
import { resolveRuntime, runScript } from '@kjanat/actions-shells';

const adapter = resolveRuntime('bash');
if (!adapter) throw new Error('Unknown runtime: bash');

process.exitCode = await runScript({ adapter, scriptPath: './script.sh', userArgs: [] });
```

## Runtimes

See the [runtime guides](docs/README.md) for examples, arguments, and prerequisites for each supported shell.

| `shell:`                                    | Aliases           | Runs                                         | Setup                                                                                    | Notes                                                                                                   |
| ------------------------------------------- | ----------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `actions-shell bash {0}`                    |                   | `bash --noprofile --norc -euo pipefail`      | Bash on the runner                                                                       | Stops on unhandled failures, unset variables and failing pipelines. Pass `+u` to allow unset variables. |
| `actions-shell bun {0}`                     | `ts`/`typescript` | `bun run`                                    | mise `bun`, or [setup-bun@v2](https://github.com/oven-sh/setup-bun)                      | TypeScript; input gets a `.ts` extension.                                                               |
| `actions-shell cargo-script {0}`            |                   | `cargo +nightly -Zscript`                    | [Nightly Rust](#rust-and-script-tools)                                                   | Requires `fn main()`.                                                                                   |
| `actions-shell cross --target <triple> {0}` |                   | `rust-script --package` + `cross run`        | [Cross guide](https://github.com/kjanat/actions-shells/blob/master/docs/cross.md)        | Inline Rust on another target. Linux host and local Docker or Podman required. Available since v0.2.0.  |
| `actions-shell csharp {0}`                  | `cs`              | `dotnet run file.cs`                         | mise `dotnet`, or [setup-dotnet@v6](https://github.com/actions/setup-dotnet), SDK 10+    | Top-level statements and `#:package` directives.                                                        |
| `actions-shell deno {0}`                    | `ts`/`typescript` | `deno run --allow-all --ext=ts`              | mise `deno`, or [setup-deno@v2](https://github.com/denoland/setup-deno)                  | TypeScript with all permissions enabled by the adapter.                                                 |
| `actions-shell fsharp {0}`                  | `fs`              | `dotnet fsi`                                 | mise `dotnet`, or [setup-dotnet@v6](https://github.com/actions/setup-dotnet)             | F# scripts.                                                                                             |
| `actions-shell go {0}`                      | `golang`          | `go build` + exec                            | mise `go`, or [setup-go@v7](https://github.com/actions/setup-go)                         | `package main` + `func main()`. Direct execution preserves `os.Exit(n)`.                                |
| `actions-shell julia {0}`                   | `jl`              | `julia`                                      | [setup-julia@v3](https://github.com/julia-actions/setup-julia), or mise `julia`          | Julia scripts.                                                                                          |
| `actions-shell kotlin {0}`                  | `kt`/`kts`        | `kotlinc -script`                            | [mise: Java + Kotlin](#runtime-setup)                                                    | Requires a JDK as well as Kotlin. `.main.kts` supports `@file:DependsOn`.                               |
| `actions-shell lua {0}`                     |                   | `lua` / `lua5.4` / `luajit`                  | [mise: Lua](#runtime-setup)                                                              | CI tests Lua on Linux and macOS.                                                                        |
| `actions-shell msvc {0}`                    |                   | Visual Studio Developer PowerShell           | Visual Studio C++ tools and PowerShell 7.4+                                              | Alias for `vs-pwsh`. Windows only.                                                                      |
| `actions-shell msys2 {0}`                   |                   | `msys2` shell helper                         | [MSYS2 setup](#msys2)                                                                    | Windows only. Keeps the environment selected by setup-msys2.                                            |
| `actions-shell node {0}`                    | `js`/`javascript` | `node`                                       | mise `node`, or [setup-node@v7](https://github.com/actions/setup-node)                   | JavaScript. Node.js selects the module type.                                                            |
| `actions-shell perl {0}`                    | `pl`              | `perl`                                       | [actions-setup-perl@v1](https://github.com/shogo82148/actions-setup-perl)                | Includes Windows support; mise `perl` is another option on supported platforms.                         |
| `actions-shell php {0}`                     |                   | `php`                                        | [setup-php@v2](https://github.com/shivammathur/setup-php)                                | Handles PHP extensions and configuration. Start the script with `<?php`.                                |
| `actions-shell pwsh {0}`                    |                   | `pwsh -NoLogo -NoProfile -NonInteractive`    | PowerShell 7.4+                                                                          | Sets error preferences at invocation time; stops on PowerShell errors and failed native commands.       |
| `actions-shell py3.x {0}`                   |                   | `python3.x` / matching `python3` or `python` | [setup-python@v7](https://github.com/actions/setup-python) with `python-version: "3.11"` | Also `python3.11`; accepts any `3.MINOR` selector and refuses other interpreter versions.               |
| `actions-shell python {0}`                  | `py`              | `python3` / `python`                         | mise `python`, or [setup-python@v7](https://github.com/actions/setup-python)             | GitHub also has a built-in `python` shell.                                                              |
| `actions-shell r {0}`                       | `rscript`         | `Rscript`                                    | [r-lib/actions/setup-r@v2](https://github.com/r-lib/actions/tree/v2/setup-r)             | Use the R community's setup action for R versions and package-repository configuration.                 |
| `actions-shell ruby {0}`                    | `rb`              | `ruby`                                       | [setup-ruby@v1](https://github.com/ruby/setup-ruby), or mise `ruby`                      | setup-ruby provides prebuilt Rubies and Bundler caching.                                                |
| `actions-shell rust {0}`                    |                   | alias for `rust-script`                      | [Rust and script tools](#rust-and-script-tools)                                          | Pin `rust-script` when the exact backend matters.                                                       |
| `actions-shell rust-script {0}`             | `rust`            | [rust-script]                                | [Rust and script tools](#rust-and-script-tools)                                          | Bare statements, `fn main()`, and embedded Cargo manifests. rust-script caches compiled artifacts.      |
| `actions-shell swift {0}`                   |                   | `swift`                                      | Swift supplied by a macOS runner, or [mise Swift](https://mise.jdx.dev/lang/swift.html)  | Top-level code. CI exercises the macOS runner's installed Swift.                                        |
| `actions-shell uv-python {0}`               | `uv`              | `uv run`                                     | mise `uv`, or [setup-uv](https://github.com/astral-sh/setup-uv)                          | Alias `uv`; supports inline dependencies, `--with`, `--python 3.11`, and `--no-project`.                |
| `actions-shell uv-python3.11 {0}`           | `uv-py3.11`       | `uv run --python 3.11`                       | Same as above                                                                            | Any `3.MINOR` selector; uv can download the requested Python.                                           |
| `actions-shell vs-cmd {0}`                  |                   | Visual Studio Developer Command Prompt       | Visual Studio C++ tools                                                                  | Windows batch syntax.                                                                                   |
| `actions-shell vs-pwsh {0}`                 | `msvc`/`msvs`     | Visual Studio Developer PowerShell           | Visual Studio C++ tools and PowerShell 7.4+                                              | Windows only. Supports `--host-arch` and `--arch`.                                                      |

The `ts` and `typescript` aliases use Deno when it is available and fall back to Bun when only Bun is available.

`actions-shell list` prints this table from the binary itself.

[rust-script]: https://rust-script.org

## Python through uv

Select Python with the runtime shorthand and declare dependencies in the script:

```yaml
- shell: actions-shell uv-python3.11 {0}
  run: |
    # /// script
    # dependencies = ["idna==3.11"]
    # ///
    import idna
    print(idna.encode("münich.example").decode())
```

`uv run` uses the current project unless you pass `--no-project`. Inline script metadata gets its own dependency environment. `actions-shell doctor uv` checks uv; Python selection and downloads happen when uv runs the script.

## Runtime setup

Use the tool versions already declared by your project. For a repository with `mise.toml`, [jdx/mise-action@v5](https://github.com/jdx/mise-action) installs those tools and exposes them to later steps:

```yaml
- uses: actions/checkout@v7
- uses: jdx/mise-action@v5
- uses: kjanat/actions-shells@v0.3.0
  with: { doctor: true, runtimes: "kotlin, lua" }
```

For workflow-only configuration, the same action accepts `mise_toml`. This is the setup used for Kotlin and Lua in this repository's Linux/macOS CI:

```yaml
- uses: jdx/mise-action@v5
  with:
    # write toml file during the step, or use a preset file in the repo
    mise_toml: |
      [tools]
      java        = "21"
      kotlin      = "2.4.21"
      lua         = "5.4"
      rust-script = "0.36.0"

      [tool_alias]
      rust-script = "cargo:rust-script"

    # OR with a preset mise.toml or .tool-versions file in the repo
    install_args: >-
      java kotlin cargo:rust-script
      ${{ case(runner.os != 'Windows', 'lua', '') }}
```

Kotlin needs both `java` and `kotlinc` on `PATH`. The macOS CI job uses the Swift toolchain already installed on the runner. Use mise's Swift support when you need a selected Swift version. Check each mise backend's platform support when building a Windows matrix; the repository currently tests Lua on Linux/macOS and Swift on macOS.

The runtime table also links maintained language-specific actions. They are useful when you need features such as Bundler caching, PHP extensions, or R package-repository setup. Configure the language version explicitly, for example `node-version: "24"`, `dotnet-version: "10.0.x"`, or `python-version: "3.14"` with the corresponding action. Use one installation approach for each runtime. For reproducible workflows, pin action commit SHAs and commit your tool versions and lockfile; [mise's CI guide](https://mise.jdx.dev/continuous-integration.html) covers locked installs.

### Rust and script tools

[dtolnay/rust-toolchain](https://github.com/dtolnay/rust-toolchain) selects a rustup toolchain, and [taiki-e/install-action@v2](https://github.com/taiki-e/install-action) installs the script executable:

```yaml
- uses: dtolnay/rust-toolchain@stable
- uses: taiki-e/install-action@v2
  with: { tool: "rust-script@0.36.0" }
```

For `cargo-script`, install `dtolnay/rust-toolchain@nightly`. For `cross`, install both `cross` and `rust-script` and provide a working container engine; the [Cross guide](https://github.com/kjanat/actions-shells/blob/master/docs/cross.md) gives the full setup and support scope. A project that already manages Rust through mise can keep that toolchain setup and install the script tools separately.

## Usage

See the [actions-rs CI workflow](https://github.com/kjanat/actions-rs/blob/51db99e661078f308e150f55644c07cde50e0679/.github/workflows/ci.yml) for a real-world example.

Per step:

```yaml
- uses: actions/setup-go@v7
  with: { go-version: stable }
- uses: kjanat/actions-shells@v0.3.0

- shell: actions-shell go {0}
  run: |
    package main
    import "fmt"
    func main() { fmt.Println("hello from Go") }
```

Job-wide:

```yaml
defaults: { run: { shell: "actions-shell deno {0}" } }
steps:
  - uses: denoland/setup-deno@v2
  - uses: kjanat/actions-shells@v0.3.0 # a `uses:` step, so the default shell does not apply to it
  - run: console.log(Deno.version.deno);
```

Runtime flags go between the runtime name and `{0}`, exactly as GitHub's `command [options] {0} [more_options]` contract allows:

```yaml
- shell: actions-shell deno --no-check --allow-net {0}
- shell: actions-shell go -tags=integration {0}
```

### Action inputs and outputs

| Input      | Default | Meaning                                                                                     |
| ---------- | ------- | ------------------------------------------------------------------------------------------- |
| `doctor`   | `false` | Print `actions-shell doctor` after install.                                                 |
| `runtimes` | `""`    | With `doctor: true`, fail the step unless these runtimes are ready, e.g. `rust-script, go`. |

| Output    | Meaning                                                         |
| --------- | --------------------------------------------------------------- |
| `bin-dir` | Directory holding the `actions-shell` shim (already on `PATH`). |
| `cli`     | Absolute path to `action.mjs`, which also runs the CLI.         |
| `version` | Installed version.                                              |

### Introspection

```console
$ actions-shell doctor rust-script
runtime:            rust-script
command:            /home/runner/.cargo/bin/rust-script
input:              file
extension required: none
version:            rust-script 0.36.0
status:             ready

$ actions-shell doctor go
runtime:            go
command:            /opt/hostedtoolcache/go/1.26.0/x64/bin/go
input:              temporary .go file
extension required: .go
version:            go version go1.26.0 linux/amd64
status:             ready

$ actions-shell describe cargo-script
$ actions-shell list
$ actions-shell doctor          # every runtime, exit 0; prints "n/18 runtimes ready"
```

`doctor <runtime>` exits 1 when the runtime is missing and emits a `::warning::` annotation on GitHub, so a failing job says *why* instead of "Process completed with exit code 1".

### Environment variables

| Variable                          | Effect                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| `ACTIONS_SHELL_<RUNTIME>_COMMAND` | Use this executable instead of the default, e.g. `ACTIONS_SHELL_CARGO_SCRIPT_COMMAND=/opt/cargo`. |
| `ACTIONS_SHELL_<RUNTIME>_ARGS`    | Extra arguments inserted before the adapter's own (quotes honoured).                              |
| `ACTIONS_SHELL_DEBUG=1`           | Print the resolved command line to stderr.                                                        |
| `ACTIONS_SHELL_KEEP=1`            | Keep the prepared source, Go binary, or Cross package after the run.                              |

`<RUNTIME>` is the runtime id upper-cased with `-` → `_`.

### Exit codes and diagnostics

- The step's exit code is the script's exit code. Signals become `128 + signal`.
- Unknown runtime: exit 2 with a did-you-mean suggestion. Runtime not on `PATH`: exit 127 with an install hint.
- For runtimes that need an extension, the sibling file is created **next to** GitHub's temp file, so compiler output reads `/home/runner/work/_temp/abc123.rs:3:5` — same directory, same name, just an extension. It is removed after the run.

### Outside GitHub

```console
actions-shell rust-script hello
actions-shell go ./script
node action.mjs deno ./script   # without the shim
```

Nothing depends on `GITHUB_*` variables, which is also how the test-suite works.

## Windows

Supported. The setup action writes both `actions-shell` (sh) and `actions-shell.cmd`, using the runner's own Node, and adds their directory to `PATH`. `actions-shells` works as well, so the repository name and the executable name are interchangeable. Paths with spaces are supported. Swift and Lua are untested on Windows; the Cross adapter supports Linux hosts.

Arguments sent through a Windows batch launcher must fit on one line and cannot contain embedded double quotes. Pass structured input through environment variables or a file when a launcher needs that text.

### MSYS2

[setup-msys2](https://github.com/msys2/setup-msys2) puts its `msys2` shell helper on `PATH` on Windows. Use it directly if you don't need the Actions Shells CLI.

```yaml
jobs:
  msys2:
    runs-on: windows-latest
    steps:
      - uses: msys2/setup-msys2@v2
        with:
          msystem: UCRT64
      - shell: msys2 {0}
        run: echo "$MSYSTEM"
```

To use the built-in wrapper, add Actions Shells after setup and use:

```yaml
- shell: actions-shell msys2 {0}
  run: echo "$MSYSTEM"
```

The wrapper delegates to the same helper, so it keeps setup's environment, login profile, and Bash behavior.

For an all-MSYS2 job, set `defaults.run.shell: msys2 {0}` at the job level. Keep the setup actions before any `run:` steps. Use `pwsh` for the readiness check so the step can find the Actions Shells shim on the Windows `PATH`.

```yaml
- shell: pwsh
  run: actions-shell doctor msys2
```

## Versioning

- `vX.Y.Z` — immutable release tags.
- `vX.Y`, `vX` — floating tags moved to the newest matching release.
- `master` — source only. **Not usable as `uses:`** (there is nothing built there).
- Every release ships `action.mjs` and `action.yml` with [build provenance attestations](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations) and a `SHA256SUMS` file:

  ```console
  gh attestation verify action.mjs --repo kjanat/actions-shells
  ```

## Why not…

- **…teach this action to install Rust/Deno/Go?** Tool managers and dedicated setup actions already handle versions, caches, architectures, mirrors and auth.
- **…wrap scripts in `main()` for the user?** Then the language in `run:` is no longer the language, and diagnostics stop matching what you wrote.
- **…one executable per language?** `actions-shell <runtime> {0}` is a single install, a single code path for exit codes, signals, Windows paths and cleanup, and a single `doctor`.

Related: [scriptisto](https://github.com/igor-petruk/scriptisto) makes compiled languages usable as shebang scripts in general; `actions-shells` only makes language runtimes satisfy GitHub's `shell:` protocol.

## License

[MIT](LICENSE)

 <!-- markdownlint-disable-file line-length -->
