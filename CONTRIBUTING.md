# Contributing

## Layout

- `src/` — TypeScript sources. `cli.ts` is the `actions-shell` executable and the GitHub Action entry point, and `setup.ts` the npm `setup-actions-shells` executable. Each runtime adapter has its own file under `src/runtimes/`, with registration in `src/runtimes/index.ts`.
- `test/unit` — no runtimes needed. `test/integration` — spawns the built `dist/cli.mjs` against every runtime it can find on `PATH` and skips the rest.
- `tsdown.config.ts` — builds the npm package into `dist` and the GitHub Action into one `action.mjs` next to `action.yml`. Each bundle starts with the `/*! */` header of its entry file. Git expands the `$Format:…$` placeholders listed in `.gitattributes` in archives; in a checkout the build fills the bundle headers from `git log`.

```sh
pnpm install
pnpm check # lint + typecheck + build + tests
pnpm build && node dist/cli.mjs doctor
```

## Adding a runtime

Add a runtime adapter file under `src/runtimes/` and register it in `adapters` in `src/runtimes/index.ts`.

- `input`: `{ kind: "file" }` when the runtime accepts an extensionless path, or `{ kind: "file", extension: ".ext" }` when it needs one (a sibling file is created next to GitHub's temp file and removed afterwards).
- `args(path, userArgs)`: put `userArgs` before the path so `shell: actions-shell x --flag {0}` works.
- `compile` only when the runtime's "run" front-end hides exit codes (see `go`).
- `prepare` when the runtime needs a generated package or commands before execution (see `cross`). Return the prepared path, prerequisite stages, environment, and cleanup callback. `requirements` supplies the tools checked by `doctor`; `platforms` bounds supported hosts. The shared runner handles stage failure, exit codes, and cancellation.
- Add a case to `test/integration/cli.test.ts`, a setup action to `ci.yml`, and a row to the README table.

The adapter must not rewrite the user's source. If a runtime needs `fn main()`, users write it.

The Cross adapter delegates script preparation to rust-script. Its container tests are opt-in locally: `ACTIONS_SHELL_TEST_CROSS=1 pnpm exec vitest run test/integration/cross.test.ts`. They require Linux, rustup, rust-script, Cross, and a working local Docker or Podman engine. CI runs them for ARM64 GNU and x86-64 musl.

## Branching and releases

- Source lives on `master`. Built files are never committed there.
- Release tags `vX.Y.Z` point to distribution commits containing `README.md`, `LICENSE`, `action.yml`, `action.mjs`, and `SHA256SUMS`. The release workflow refuses to overwrite these tags. A rerun accepts a tag whose tree and source commit match its own build. Enable **Settings → Tags → Tag protection** (or immutable releases) on the repository so they cannot be moved by hand either.
- `vX.Y` and `vX` are floating and force-moved to the newest matching release.
- Start a release with `bunx @kjanat/beepboop release <version>`. The workflow builds from the source GitHub Actions extracts for the `$/` action at the commit selected by Beepboop. It publishes both npm packages at the same version and publishes the scoped package to GitHub Packages. The GitHub Release attaches `action.mjs` and `SHA256SUMS`. GitHub serves the Action archive from the distribution tag.
- The first `actions-shells` publication uses the existing Beepboop bootstrap credential, which must be allowed to create the npm package. Once the package exists, configure its npm trusted publisher for later releases with `npm trust github actions-shells --repo kjanat/actions-shells --file release.yml --allow-publish`.
- For release reruns to restore missing or older npm dist-tags without republishing, both npm packages must allow `npm dist-tag` for the `release.yml` trusted publisher. This is separate from direct-publish permission. Reruns refuse newer channel targets or mismatched package bytes.
- GitHub Release reruns verify both asset files against the build, upload only missing files, and publish a draft only after verification. They never replace a completed asset with different bytes.
- Beepboop checks the bootstrap grant before dispatch while the stream declares it. When retiring the grant after trusted publishing is configured, remove the stream's credential declaration and the workflow's first-publication steps together.
- `@master` is not usable as an action ref (no built files). Consumers use `@v1`, `@v1.2`, `@v1.2.3` or a commit SHA of a release tag.

 <!-- markdownlint-disable-file line-length -->
