<p align="center"><img src="app/assets/brand/ait-pulse.svg" width="96" height="96" alt="AIT Pulse"></p>

<h1 align="center">AIT Pulse</h1>
<p align="center"><em>Local-first test-day schedule coordination, live Gantt control, and read-only progress display</em></p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

## Status

Public release **v0.4.3** (`Apache-2.0`), part of [OpenAstronautics AIT Software Collection](https://github.com/OpenAstronautics/AITSoftwareCollection). Three desktop roles — **AIT Pulse** (Control console), **AIT Pulse Server** (Sync server & manager), and **AIT Pulse Board** (Read-only display) — share version `0.4.3`.

> **Verification boundary:** Source builds, unit/API/concurrency tests, synthetic demo workflows, and isolated user-session Control / Server / Board coordination are verified on Windows 10/11 x64. Windows SCM system-service installation (`PulseService.cs`) and code-signed enterprise deployment require separate administrator/environment qualification.

## Current development candidate

Version 0.5.6 separates built-in board preferences from Control, reflows the profile library and editor, and shows selectable interference sources with outward waves.

The local candidate includes independent display settings, a workload overview with configurable hours before and after now, a resizable window that pauses tracking on manual navigation, automatic edge scrolling during task edits, a left-to-right activity sweep, user center readiness checks, seven task statuses, sequence events, project libraries, a tabbed sidebar with searchable tools and independent conversations, language settings and a read-only MCP adapter. See [field workflows and compatibility](docs/field-contract.md). Public release remains 0.4.3 until a separate publication.

## What it does

- **Control console (`AIT-Pulse`)**: Import 4-column `.xlsx` plans, edit task durations/intervals/parallel groups, manage reusable `.aitprofile` scene rosters and `.aitseq` sequences, track seven scheduling and execution states with undo/redo, and explore the built-in 16-task synthetic light show rehearsal at 12:30 with two interference scopes.
- **Sync server (`AIT-Pulse-Server`)**: Local HTTPS/TLS synchronization hub with pairing codes, certificate fingerprint pinning, Lead/Operator/Viewer roles, live revision fan-out, and JSON/SQLite backup & restore.
- **Read-only board (`AIT-Pulse-Board`)**: Fullscreen or multi-monitor display client with enforced read-only permissions at both native IPC and API layers.

## What it does not do

- The default workflow stays local. An explicitly configured assistant model receives a question and an optional user-approved session summary.
- Does not grant write authority to Board/Viewer clients.
- Does not bundle third-party Python or Microsoft Visual C++ runtimes inside Git history (provisioned cleanly at build time per `app/THIRD-PARTY.txt`).

## Build from source (Windows x64)

Prerequisites: PowerShell 7+, Node.js 20+, Rust 1.85+ (MSVC toolchain), Python 3.11+ (with `openpyxl`, `defusedxml`; plus `cryptography` for Server), .NET Framework 4.x `csc.exe` (for optional SCM worker), and NSIS 3.x (for optional installers).

1. **Provision local shared packages (`@ait/ait-ui@0.2.1` and `@ait/ait-sdk@0.2.0`)**:

```powershell
# Use local archives already staged under vendor (the candidate packages are not published):
./bootstrap.ps1

# Offline (using pre-downloaded tarballs verified against libraries.json):
./bootstrap.ps1 -VendorDir <path-to-shared-tarballs>

# Or build directly from clean pinned checkouts of ait-ui and ait-sdk:
./bootstrap.ps1 -SharedRoot <parent-dir-of-ait-ui-and-ait-sdk>
```

2. **Build shared frontend bundle and run deterministic tests**:

```powershell
node bundle.mjs
node --test qa/exchange.test.mjs
cargo test --manifest-path host/Cargo.toml --locked
```

3. **Provision app-local Python runtime (`app/runtime` and `app/server-extra`)** from official python.org Windows x64 distributions and PyPI (`openpyxl==3.1.5`, `defusedxml==0.7.1`, and `cryptography` for Server), then run `./build.ps1 -RunTests` to build the three Windows desktop binaries.

## Dependencies

- `@ait/ait-ui` `0.2.1` ([OpenAstronautics/ait-ui](https://github.com/OpenAstronautics/ait-ui), Apache-2.0)
- `@ait/ait-sdk` `0.2.0` ([OpenAstronautics/ait-sdk](https://github.com/OpenAstronautics/ait-sdk), Apache-2.0)
- Shared Evergreen WebView2 runtime on Windows 10/11 x64
- Third-party component licenses: [app/THIRD-PARTY.txt](app/THIRD-PARTY.txt)

## Architecture & docs

- [ARCHITECTURE.md](ARCHITECTURE.md) (AIT-4L v0.3.0 pinned at `dc5ba6feebb8`)
- [docs/AIT-MERIDIAN.md](docs/AIT-MERIDIAN.md)
- [user/USER-MODE.md](user/USER-MODE.md)

## License and data

Licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE). All built-in demo plans (`app/samples/demo.*`), templates, and QA fixtures are 100% synthetic.
