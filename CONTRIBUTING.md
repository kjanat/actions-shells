# Contributing

## Layout

- `src/` — TypeScript sources. `cli.ts` is the `actions-shell` executable, `setup.ts` the GitHub Action entry point. Runtime adapters live in `src/runtimes/index.ts`.
- `test/unit` — no runtimes needed. `test/integration` — spawns the built `cli.mjs` against every runtime it can find on `PATH` and skips the rest.
- `tsdown.config.ts` — bundles `cli.mjs` and `setup.mjs` into the repo root (git-ignored).
- `scripts/assemble-release.ts` — copies the five release files into `release/`.

```sh
pnpm install
pnpm check # lint + typecheck + build + tests
pnpm build && node cli.mjs doctor
```

## Adding a runtime

Add one entry to `adapters` in `src/runtimes/index.ts`:

- `input`: `{ kind: "file" }` when the runtime accepts an extensionless path, or `{ kind: "file", extension: ".ext" }` when it needs one (a sibling file is created next to GitHub's temp file and removed afterwards).
- `args(path, userArgs)`: put `userArgs` before the path so `shell: actions-shell x --flag {0}` works.
- `compile` only when the runtime's "run" front-end hides exit codes (see `go`).
- `prepare` when the runtime needs a generated package or commands before execution (see `cross`). Return the prepared path, prerequisite stages, environment, and cleanup callback. `requirements` supplies the tools checked by `doctor`; `platforms` bounds supported hosts. The shared runner handles stage failure, exit codes, and cancellation.
- Add a case to `test/integration/cli.test.ts`, a setup action to `ci.yml`, and a row to the README table.

The adapter must not rewrite the user's source. If a runtime needs `fn main()`, users write it.

The Cross adapter delegates script preparation to rust-script. Its container tests are opt-in locally: `ACTIONS_SHELL_TEST_CROSS=1 pnpm exec vitest run test/integration/cross.test.ts`. They require Linux, rustup, rust-script, Cross, and a working local Docker or Podman engine. CI runs them for ARM64 GNU and x86-64 musl.

## Branching and releases

- Source lives on `master`. Built files are never committed there.
- Release tags `vX.Y.Z` are orphan commits containing only `README.md`, `LICENSE`, `action.yml`, `cli.mjs` and `setup.mjs`. They are immutable: the release workflow refuses to overwrite one. Enable **Settings → Tags → Tag protection** (or immutable releases) on the repository so they cannot be moved by hand either.
- `vX.Y` and `vX` are floating and force-moved to the newest matching release.
- Start a release with `bunx @kjanat/beepboop release <version>`. The workflow builds the source commit selected by Beepboop, runs the tests, and publishes both npm packages at the same version. It also publishes the scoped package to GitHub Packages and creates the GitHub Release with the Action tarball, loose files, and `SHA256SUMS`.
- The first `actions-shells` publication uses the existing Beepboop bootstrap credential, which must be allowed to create the npm package. Once the package exists, configure its npm trusted publisher for later releases with `npm trust github actions-shells --repo kjanat/actions-shells --file release.yml --allow-publish`.
- Beepboop checks the bootstrap grant before dispatch while the stream declares it. When retiring the grant after trusted publishing is configured, remove the stream's credential declaration and the workflow's first-publication steps together.
- `@master` is not usable as an action ref (no built files). Consumers use `@v1`, `@v1.2`, `@v1.2.3` or a commit SHA of a release tag.

 <!-- markdownlint-disable-file line-length -->
