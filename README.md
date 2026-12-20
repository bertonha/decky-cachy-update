# CachyOS Update

A [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) plugin that runs `cachy-update` from the Steam Deck quick-access menu.

## Features

- One-button update from the QAM — no desktop mode required
- Real-time streaming output, pushed from the backend as it is produced
- Send input to the running process (sudo password, confirmations, etc.)
- The run gets a real controlling terminal, so `sudo` prompts behave normally
- Closing the page mid-update asks first, then stops the update safely
- Colors and in-place progress bars, including `pacman`'s parallel downloads
- Passwords are hidden as you type them
- The output can be scrolled with the controller, and stays put while you read back
- The system is kept awake while an update runs

## Requirements

- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) installed on your Steam Deck
- CachyOS with `cachy-update` available at `/usr/bin/cachy-update`

## Installation

1. Download `decky-cachy-update.zip` from the [latest release](https://github.com/bertonha/decky-cachy-update/releases/latest) and transfer it to your Steam Deck
2. In Gaming Mode, open the quick-access menu (···) → **Decky** → **Settings** → enable **Developer Mode**
3. Still in Decky Settings, open the **Developer** section and choose **Install plugin from ZIP file**
4. Select the downloaded `decky-cachy-update.zip`

## Usage

Open the quick-access menu (···) → **CachyOS Update** → **Run update**. The update starts right away, or, if one is already running, the page shows it.

Output streams in real-time. If the process asks for input (e.g. a sudo password or confirmation prompt), type it in the **Input** field and press **Send**.

Pressing **Close** during an update asks whether to continue or to stop and close, unless `cachy-update` is only waiting for a key press, as at the end. Stopping sends Ctrl-C first, so `pacman` can finish the package it is on, and only forces the issue if that is ignored.

## Development

Requires Node.js 22+ and pnpm (pinned via `packageManager` — `corepack enable` picks up the right version).

```bash
pnpm install
pnpm watch      # rebuild dist/index.js on change
pnpm check      # typecheck + lint
pnpm test       # test the interface against a fake backend
pnpm package    # build and produce decky-cachy-update.zip
pnpm serve      # serve the zip on the LAN; --short serves it as a.zip
```

The backend's development tools are managed with [uv](https://docs.astral.sh/uv/),
which also installs the right Python version. The plugin itself has no Python
dependencies.

```bash
uv sync               # install the tools (uv run also does this on demand)
uv run ruff check     # lint
uv run ruff format    # format
uv run ty check       # typecheck
uv run pytest         # test
```

### Pre-commit hooks

Hooks are defined in `.pre-commit-config.yaml` and run with
[prek](https://github.com/j178/prek). Plain `pre-commit` won't work, because the
config uses prek's built-in hooks:

```bash
prek install          # once, to enable the hooks on commit
prek run --all-files  # run everything on demand
```

They cover ruff (lint + format), `ty check` and biome (lint + format), all using the
versions from the lockfiles so they match CI, plus `tsc --noEmit`, shellcheck,
actionlint, whitespace and JSON/YAML/TOML sanity checks, an up-to-date `uv.lock`, and
a guard that keeps the `version` in `package.json` and `pyproject.toml` in sync.

### Architecture

| Path | Role |
| --- | --- |
| `main.py` | Backend entry point: the calls the frontend can make and the events it gets. |
| `py_modules/cachy_update/session.py` | Runs `cachy-update` on a pty, and stops it safely. |
| `py_modules/cachy_update/inhibitor.py` | Keeps the system awake during a run. |
| `py_modules/cachy_update/screen.py` | Terminal model that turns raw output into lines. |
| `src/api/` | Typed wrappers around the backend's callables and events. |
| `src/hooks/useSession.ts` | Mirrors the backend session into React state. |
| `src/components/` | The quick-access button and the full-screen terminal page. |
| `scripts/package.sh` | Assembles the release zip. |

The backend owns the command it runs; the frontend cannot choose it. Output is
interpreted by a small terminal model and pushed as `cachy_update/output` events
carrying only the lines that changed. `get_state` returns the authoritative transcript,
which the frontend falls back on when a run fails or an update doesn't fit its copy.

### Releasing

Bump `version` in `package.json`, and in `pyproject.toml` and `uv.lock` with
`uv version` (hooks check they all match). Commit, then push a matching tag:

```bash
uv version 0.0.12
git tag v0.0.12 && git push --tags
```

The release workflow runs the CI checks on the tag, verifies it matches `package.json`,
builds the zip, and attaches it to a GitHub release.

## License

BSD-3-Clause
