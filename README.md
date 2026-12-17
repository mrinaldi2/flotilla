<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/wordmark-dark.png">
    <img src="assets/brand/wordmark-light.png" alt="Flotilla" width="300">
  </picture>
</h1>

Flotilla was called The Hermes, and Gravity before that; see
[Upgrading from The Hermes](#upgrading-from-the-hermes) for what the rename
changes on an existing machine.

Always-on, multi-bot desktop app with Claude Code or Codex CLI as the agent runtime.
A Rust daemon (`flotillad`) runs on macOS or Windows; the Tauri desktop client attaches
from any machine. The public homepage is
[mrinaldi2.github.io/flotilla](https://mrinaldi2.github.io/flotilla/).
See the [architecture](docs/architecture.md) for the system
design and the [control-plane protocol](docs/protocol.md) for client APIs.
Native Windows x64 builds and local-daemon setup are described in
[Windows build instructions](docs/windows.md).

Builds and tests require no Linear, PostHog, or Cloudflare account. Running real
bots requires your own installation and authentication for the chosen CLI; the test
runtime works without it. See [public-build configuration](docs/public-builds.md)
for telemetry, releases, and secret scanning.

Choose each bot's CLI in **Bot info → Bot runtime**. See
[bot runtimes](docs/bot-runtimes.md) for setup, configuration and the native Codex terminal.

## Layout

```
crates/bus/       shared types, SQLite schema, envelope format
crates/flotillad/      daemon: runtime adapters, durable delivery, scheduler,
                  MCP bridge, WebSocket control plane
apps/desktop/     Tauri v2 + React + xterm.js client
apps/marketing/   public homepage, published to GitHub Pages
docs/             architecture, WS protocol v2, public-build configuration
ops/              launchd plist + example flotillad.toml
scripts/          repository checks (file-length rule)
```

## Build & test

After installing the desktop and marketing dependencies, run `pnpm run verify`
from the repository root for the full verification suite (macOS and Docker
required). See [CONTRIBUTING.md](CONTRIBUTING.md) for setup.

```sh
# Daemon
cargo build --release            # target/release/flotillad
cargo test --workspace           # unit + integration (uses the runtime double)
cargo clippy --workspace --all-targets
cargo fmt --all --check

# Desktop client
cd apps/desktop
pnpm install
pnpm typecheck && pnpm build     # frontend
../../scripts/prepare-sidecar.sh # stage flotillad as the bundled sidecar (once,
                                 # and after daemon changes)
pnpm tauri dev                   # run the app
```

## Code rules & tooling

**No source file may exceed 400 lines.** Split by concern instead of growing a
file: `crates/flotillad/src/db/`, `crates/flotillad/src/ws/` and `apps/desktop/src/app/`
are the reference examples.

```sh
./scripts/check-file-length.sh   # enforces the limit for Rust + CSS
```

TypeScript is covered by oxlint's `max-lines` rule instead, so the limit is
checked in two places for two toolchains.

The desktop client carries the JS/TS toolchain; `pnpm check` runs the whole
gate and is what CI (and a pre-push hook, if you add one) should call:

```sh
cd apps/desktop
pnpm check          # typecheck + format + lint + knip + tests-with-coverage + fallow
```

| Command | Tool | What it enforces |
| --- | --- | --- |
| `pnpm typecheck` | tsc | strict types, no emit |
| `pnpm format:check` / `pnpm format` | [oxfmt](https://oxc.rs) | formatting (`.oxfmtrc.json`) |
| `pnpm lint` / `pnpm lint:fix` | [oxlint](https://oxc.rs) | correctness, suspicious, perf, React/a11y, `max-lines: 400` (`.oxlintrc.json`) |
| `pnpm knip` | [knip](https://knip.dev) | unused files, exports and dependencies (`knip.json`) |
| `pnpm test` / `pnpm test:watch` | [vitest](https://vitest.dev) + jsdom + Testing Library | unit and component tests (`vitest.config.ts`) |
| `pnpm test:coverage` | vitest + v8 | writes `coverage/coverage-final.json` |
| `pnpm fallow` | [fallow](https://fallow.tools) | dead code, duplication, complexity and CRAP thresholds (`fallow.config.json`) |

### Tests and CRAP

`fallow health` scores untested complexity as CRAP (`CC² × (1 − coverage)³ + CC`),
so it only passes with a real coverage report: `fallow.config.json` points
`health.coverage` at `coverage/coverage-final.json`, and `pnpm check` runs
`test:coverage` before `fallow`. Running `pnpm fallow` on its own after changing
code will read a stale report — run `pnpm test:coverage` first.

Components are tested against `FakeDaemon` (`src/test/fakeDaemon.ts`), an
in-memory implementation of the `DaemonApi` interface in `src/protocol/api.ts`.
That interface exists so nothing in the UI depends on the concrete
`DaemonClient`, and so the double needs no type casts. `DaemonClient` itself is
tested against a scripted `WebSocket` (`src/test/fakeWebSocket.ts`).

### Pre-commit hook

`.githooks/pre-commit` runs oxfmt, oxlint and fallow's coverage-independent
checks (`dead-code`, `dupes`) whenever a commit touches
`apps/desktop/`. Enable it once per clone (it is a native git hook — no
dependency, and `core.hooksPath` is relative so it covers every worktree):

```sh
git config core.hooksPath .githooks
```

`fallow health` is deliberately left out of the hook: it needs a fresh coverage
report, and regenerating one on every commit is too slow. `pnpm check` covers it.

The hook inspects the working tree rather than the index, so a partial
staged-hunk commit is checked against the files as they are on disk. Resolve
validation failures before committing.

## Install (end users)

Open the release DMG and drag **Flotilla** to Applications. A notarized Mac
release opens normally. An ad-hoc signed release (no Apple Developer ID on the
build) asks you to confirm the first open: right-click or Control-click
**Flotilla**, choose **Open**, then **Open** again, or use System Settings →
Privacy & Security → **Open Anyway**. If macOS says the app is damaged and
should be moved to the Trash, the download was quarantined and the bundle has
no resource seal — that is the state of releases through 0.24.0. Move Flotilla
to Applications and clear the flag once:

```sh
xattr -cr "/Applications/Flotilla.app"
```

On Windows, run the release `x64-setup.exe` installer. The app bundles
the daemon as a signed sidecar; on first launch a setup wizard either installs
it as a launchd user agent on this Mac (one click, no sudo) or attaches to a
remote daemon with a device token. Headless machines skip the app:
`./flotillad service install` from the release tarball does the same
install, and `service status` / `service restart` / `service uninstall` manage
it.

A daemon already answering on `49777` stops the install: Flotilla refuses to
start rather than run a second one against the same state. If something else —
not a daemon — holds `49777`, the app-managed service waits a few seconds, then
serves on a free port instead and the app follows it there. That moves the bot
bus off the allowlisted `http://127.0.0.1:49777/mcp` URL, which a policy-managed
Mac silently drops, so Settings → Connection flags it and the daemon restarts
onto `49777` as soon as it comes free. Set `negotiate_port = false` in
`flotillad.toml` to get a daemon that refuses to start instead.

## Run the whole stack (development)

`scripts/dev.sh` starts a workspace-private daemon and the client against it —
nothing touches `~/.flotilla`, so it can run beside the installed production
daemon and beside other checkouts:

```sh
./scripts/dev.sh                     # flotillad + the real Tauri window
./scripts/dev.sh web                 # flotillad + Vite frontend in the browser
FLOTILLA_RUNTIME=double ./scripts/dev.sh # deterministic echo runtime, no tokens spent
```

The daemon gets its own home at `.dev/flotillad/` (gitignored) with a generated
`flotillad.toml`. Ports derive from `CONDUCTOR_PORT` when Conductor sets it —
frontend on `CONDUCTOR_PORT`, daemon on `CONDUCTOR_PORT+1`, defaulting to
1420/1421 — so parallel workspaces do not collide. In browser mode the script
prints the `localStorage` snippet that points the page at that daemon; the
Tauri window picks the daemon up from `FLOTILLA_HOME`.

Conductor drives the same script from `.conductor/settings.toml`: the **dev**,
**dev-double**, **app** and **test** run scripts, with `setup` installing the
frontend dependencies.

## Run the daemon (development)

```sh
mkdir -p ~/.flotilla
cp ops/flotillad.example.toml ~/.flotilla/flotillad.toml   # optional; defaults are sane
cargo run -p flotillad                                   # or: flotillad --config <path>
curl http://127.0.0.1:49777/health
```

On first start the daemon generates `~/.flotilla/secrets/client.token`
(mode 0600), which the desktop client reads automatically on the same machine.

For a remote client (laptop over Tailscale), do **not** copy the owner token.
Create a device-scoped credential instead — Devices panel in the app, or
`create_device` over the protocol — choose `read` and/or `control` grants,
and enter the one-time token plus the Tailscale host/port in the remote app's
connection settings. Revoking the device immediately prevents reconnection.

### Backup & restore

```sh
flotillad backup                       # ~/.flotilla/backups/backup-<timestamp>
flotillad backup --out /path/to/dir
flotillad restore --from /path/to/dir  # refuses if a db exists
flotillad restore --from /path/to/dir --overwrite   # moves current db aside first
```

Backups use SQLite's online backup API and include configuration manifests
(project/bot config files) but never secrets or bot workspaces. Before a
daemon migrates an older database it takes the same backup, into
`backups/pre-migration-<timestamp>-schema-<from>-to-<to>`, and refuses to
start if it can't; the newest three of those are kept. Retention
pruning (messages, deliveries, routine runs; FTS index kept in sync) runs
daily by default — see `[retention]` in `flotillad.toml`.

## Mac mini service

```sh
cargo build --release
./target/release/flotillad service install   # binary → ~/.flotilla/bin, launchd user agent
sudo pmset -a sleep 0 disablesleep 1    # keep the mini awake
```

`service install` copies the invoked binary to `~/.flotilla/bin/flotillad`,
writes `~/.flotilla/flotillad.toml` if missing, and bootstraps the
`com.manuelrinaldi.flotillad` launchd agent — rerun it after a rebuild to upgrade in
place. `service restart` bounces that agent without touching the install, which
kills every running bot session mid-turn; Settings → Connection offers the same
thing behind a confirmation. `ops/com.manuelrinaldi.flotillad.plist` remains for
fully manual setups.

### Upgrading from The Hermes

The Hermes kept its state in `~/.thehermes` under the launchd label
`com.manuelrinaldi.thehermesd` (Windows task `The Hermes-…`), and releases
before 0.15 (Gravity) in `~/.gravity` under `in.mikolajczuk.gravityd`
(Windows task `Gravity-…`). The first `flotillad service install` (the app
runs it, and so does the Windows installer) stops every older service and its
bot sessions, moves the newest old home to `~/.flotilla` with
`flotillad migrate-home`, and installs `com.manuelrinaldi.flotillad`; a failed
migration is rolled back and the old service restarted. To look first, or to
undo:

```sh
flotillad migrate-home --dry-run    # paths, rows and transcript dirs it would touch
flotillad migrate-home              # backup, move, rewrite paths, rename transcript dirs
flotillad migrate-home --rollback   # reverse it from the log in migrate-home.json
```

The move backs up the database first, keeps every bot's Claude Code
transcripts and memory by renaming their `~/.claude/projects` directories,
re-keys peer-link tokens kept in the macOS Keychain, and leaves `~/.thehermes`
as a link to `~/.flotilla` for one release. The earlier move's log is kept as
`migrate-home.gravity-to-thehermes.json`.

What else changes:

- **macOS app:** `Flotilla.app` (`com.manuelrinaldi.flotilla`) is a new app to
  macOS. It takes over The Hermes's preferences on its first launch and tells
  you when `/Applications/The Hermes.app` can go to the Trash. macOS asks again
  for microphone, speech recognition and accessibility access.
- **Windows:** the installer takes over `Program Files\The Hermes` (shortcuts,
  uninstall entry, files once the new service runs).
- **Old names still accepted:** `THEHERMES_*` and `GRAVITY_*`
  variables, `hermes/*` JSON-RPC methods, `hermes://item/` card links, the
  `hermes-bus` tool names in old transcripts, `.gravity-worktree.json` and
  `gravity/<bot>` branches in bots' repositories, and a repository's
  `.hermes/` review policy (both `.flotilla/` and `.hermes/` stay
  owner-reviewed).
- **Phones:** the iPhone app is a new app too; pair it again from Devices and
  revoke the old device. The daemon keeps every device record.

## How it works, briefly

- Each **bot** is a provisioned directory (`~/.flotilla/projects/<p>/bots/<b>`)
  with `system.md`, `mcp.json`, and a workspace containing `CLAUDE.md` and
  cooperative `.claude/settings.json` (permission rules + lifecycle hooks that
  report state to the daemon). The runtime adapter spawns `claude` there in a
  PTY; the client renders it with xterm.js, preserving native prompts.
- **Messages** are durable rows before delivery. A worker leases due
  deliveries, posts rendered envelopes (`[msg #42 from BOB · task] …`)
  to the session's inbox socket, retries with backoff, and surfaces terminal
  failures. Bots consume and acknowledge via the `flotilla-bus` MCP server
  (`send_message`, `complete_task`, `check_inbox`, …) with per-bot scoped
  tokens.
- **Bot-to-bot sends** create one task + one delivery per message, with hop
  counts and origin chains for loop prevention.
- **Routines** use cron, interval, or named-signal triggers with unique
  occurrences, leases, overlap policies, and catch-up on restart. Bots can
  create and manage their own routines, which are enabled on creation.
- The **WS control plane** (protocol v2) is authenticated, versioned, and
  reconnectable with terminal replay cursors. Multiple clients can watch a bot;
  clients with the `control` grant can type and resize its terminal.

## Contributing

Bug reports, documentation fixes, and code changes are welcome.

1. **Find or open an issue.** Search [Flotilla Issues](https://github.com/mrinaldi2/flotilla/issues) first. For bugs, include the app and daemon versions, your OS, and steps to reproduce. For a larger feature, open an issue to discuss the approach before coding.
2. **Fork the repo and branch from `main`.** Follow the [development setup](CONTRIBUTING.md#development-setup). You can run the app with the test runtime without signing into Claude Code or Codex.
3. **Open a focused pull request against `main`.** Link the issue, explain **What**, **Why**, and **How tested**, and include screenshots for visible changes. List the checks you ran and anything you couldn't run. GitHub may ask a maintainer to approve checks from a fork before they start.

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup commands and the full checklist.

## License

Flotilla is licensed under the [MIT License](LICENSE). Third-party dependencies
retain their respective licenses.
