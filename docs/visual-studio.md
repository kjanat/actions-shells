# Visual Studio developer shells

Use `actions-shell msvc {0}` on Windows to run a PowerShell step with `cl.exe`, `link.exe`, and the Visual Studio build environment. For a batch step, use `actions-shell vs-cmd {0}`.

```yaml
jobs:
  build:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v7
      - uses: kjanat/actions-shells@<release-with-visual-studio-support>
        with: { doctor: true, runtimes: msvc }
      - shell: actions-shell msvc {0}
        env:
          MAKE_GOAL: check-dist-windows-amd64
        run: make '${{ env.MAKE_GOAL }}' WINDOWS_TOOLCHAIN=cl
      - shell: actions-shell vs-cmd {0}
        run: msbuild MySolution.sln /p:Configuration=Release
```

Install Visual Studio or Visual Studio Build Tools with the **Desktop development with C++** workload on self-hosted Windows runners. The shell uses Microsoft's `vswhere.exe` to locate the newest stable installation with the requested MSVC components. `vs-pwsh`, also available as `msvc` and `msvs`, requires PowerShell 7.4 or newer and stops on unhandled PowerShell errors or failed native commands. `vs-cmd` uses batch error handling. Use `|| exit /b` after a command if its failure should stop a multi-command batch step.

## Architecture

By default the compiler host matches the architecture of Node running the
action, and the target matches the host. Place flags before `{0}`.

| Argument      | Values                       |
| ------------- | ---------------------------- |
| `--host-arch` | `x86`, `x64`, `arm64`        |
| `--arch`      | `x86`, `x64`, `arm`, `arm64` |

`amd64` and `aarch64` are accepted as aliases for `x64` and `arm64`. Target support depends on the installed MSVC components. For example, `shell: actions-shell msvc --host-arch x64 --arch arm64 {0}` uses the x64-hosted ARM64 compiler.

## Temporary files

On GitHub Actions, the step sets `TMPDIR`, `TEMP`, and `TMP` to an existing directory on the workspace drive. It prefers a valid `TMPDIR` there, including paths like `/d/tmp` translated to `D:\tmp`, then `RUNNER_TEMP` if it's on the same drive. If neither fits, it creates a per-step directory inside the workspace and removes it when the step finishes. Native build tools receive a Windows path. Locally, without `GITHUB_WORKSPACE`, the step inherits the normal temporary directory settings.
