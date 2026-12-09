# Contributing to Flotilla

Report bugs and propose changes through [GitHub issues](https://github.com/mrinaldi2/flotilla/issues).
Include the app and daemon versions, operating system, steps to reproduce, and
expected and actual behavior. Remove tokens, personal paths, and private project
content from logs and screenshots. See [SECURITY.md](SECURITY.md) for security
reports.

## Issue tracking

GitHub Issues is the source of truth for all Flotilla work, including internal
maintainer tasks and follow-ups. Use this repository's issues instead of Linear
or `USE-XXX` identifiers. Search for an existing issue before opening one, and
reference it as `#123` in discussions and pull requests. Use `Fixes #123` when a
PR fully resolves the issue.

The same workflow applies to coding agents; see [AGENTS.md](AGENTS.md). Review
private backlog items for sensitive information before proposing any migration
to public issues. Security reports belong in the private channel described in
[SECURITY.md](SECURITY.md).

## Development setup

Fork [Flotilla](https://github.com/mrinaldi2/flotilla/fork) on GitHub, then
clone your fork and create a topic branch from `main`.

Use a current stable Rust toolchain, Node.js 22, and pnpm 11. Building the native
macOS app requires Xcode Command Line Tools. Official binaries target Apple
Silicon macOS and Windows x64. See
[Windows setup](docs/windows.md) for native prerequisites and PowerShell commands. Docker is required
for the visual regression suite.

```sh
git clone https://github.com/YOUR-USERNAME/flotilla.git
cd flotilla
git switch -c my-change
pnpm --dir apps/desktop install --frozen-lockfile
pnpm --dir apps/marketing install --frozen-lockfile
cargo build --workspace
./scripts/dev.sh
```

Real bots require your own installation and authentication for Claude Code or
Codex CLI, depending on the bot's runtime. Use
`FLOTILLA_RUNTIME=double ./scripts/dev.sh` to run the deterministic test runtime
without either account. Development state stays under `.dev/`.

Start with the [README](README.md), [architecture](docs/architecture.md), and
[protocol](docs/protocol.md). Optional telemetry, signing, and hosting configuration
is described in [public builds](docs/public-builds.md); no maintainer service
credentials are required to build or test.

## Validation

After installing the dependencies above, run the full checks from the repository
root before opening a pull request:

```sh
pnpm run verify
```

This runs Rust and native-shell checks, desktop and marketing typechecking,
linting, tests and builds, the file-length check, and visual regression tests.
It stops on the first failure. Native-shell checks run on the host platform;
visual verification requires running Docker with Linux containers.

The daemon's integration tests build as one program, `integration`. To run one
file's tests, name the file as a module path:

```sh
cargo test -p flotillad --test integration board_import::
```

`owner_ticket_obs` and `quiesce_reap` are programs of their own, because each
owns state that is per process.

Visual baselines must be generated in the pinned CI container; use the
repository's visual regression workflow when accepting
intentional changes. Do not bypass hooks or checks to make a change pass.

## Pull requests

For larger changes, open or comment on an issue before coding so maintainers
can weigh in on the approach. Small documentation fixes can go straight to a
pull request.

Keep changes focused and preserve strict TypeScript checks. Add tests for changed
behavior and update documentation where needed. Never commit credentials, local
configuration, daemon state, or `.context/` files.

Use conventional commit titles, such as `fix(desktop): reconnect after daemon restart`.
Target `main` and structure the description with **What**, **Why**, and
**How tested** sections. Link the relevant GitHub issue, list the exact checks
performed, and call out migrations, compatibility changes, and any checks you
could not run. Include screenshots for visible UI changes.

GitHub may hold Actions runs from a fork for maintainer approval. If checks
show **Awaiting approval**, list your local checks in the PR and wait for a
maintainer to start CI.
