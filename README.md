<p align="center"><img src="app/assets/brand/ait-pulse.svg" width="96" height="96" alt="AIT Pulse"></p>

<h1 align="center">AIT Pulse</h1>
<p align="center"><em>Local-first test-day schedule coordination, live Gantt control, and read-only progress display</em></p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

## Status

Source version **v0.5.8** (`Apache-2.0`), part of [OpenAstronautics AIT Software Collection](https://github.com/OpenAstronautics/AITSoftwareCollection). Three desktop roles — **AIT Pulse** (Control console), **AIT Pulse Server** (Sync server & manager), and **AIT Pulse Board** (Read-only display) — share version `0.5.7`.

> **Verification boundary:** Source builds, unit/API/concurrency tests, synthetic demo workflows, and isolated user-session Control / Server / Board coordination are verified on Windows 10/11 x64. Windows SCM system-service installation (`PulseService.cs`) and code-signed enterprise deployment require separate administrator/environment qualification.

## Changes in 0.5.8

Edit scheduling, program state, highlighting, warnings and interference in one task window. New centers save both sections as one revision with a single undo. With an older center, save one section at a time. Browser boards use a session-only viewer reference and may need to pair again. Compatible remote APIs require public HTTPS destinations. Use the LAN preset for private IPv4 deployments.

## Changes in 0.5.7

Program state, interference warnings, library selection, display preferences, language and confirmations use a shared dialog layout. Controls stack in narrow windows. Only the body scrolls, keeping the actions available. Interference targets appear when you select specific teams.

This version includes independent display settings, a workload overview with configurable hours before and after now, a resizable window that pauses tracking on manual navigation, automatic edge scrolling during task edits, a left-to-right activity sweep, user center readiness checks, seven task statuses, sequence events, project libraries, a tabbed sidebar with searchable tools and independent conversations, language settings and a read-only MCP adapter. See [field workflows and compatibility](docs/field-contract.md). This source tag does not include Windows installers.

### Model connections and task activity

Open a side chat from the Control sidebar. Local queries can summarize the current workload, selected tasks and interference without a model. For inference, select a provider and enter its connection details. No credentials are bundled.

| Connection | Configuration |
| --- | --- |
| DeepSeek LAN | Enter the private IPv4 or loopback base URL and the model identifier configured by your administrator. The server must expose OpenAI-compatible Chat Completions. Prefer HTTPS. Plain HTTP exposes the entire exchange, including any key, on the network. |
| DeepSeek API | Supply a DeepSeek key and an available model. The destination is fixed to [DeepSeek Chat Completions](https://api-docs.deepseek.com/). |
| OpenAI GPT | Supply an OpenAI API key and an available GPT model. Pulse uses the [Responses API](https://developers.openai.com/api/docs/guides/text) with `store: false`. API billing is separate from ChatGPT subscriptions. |
| Compatible | Enter an HTTPS base or full chat completions URL. Loopback also accepts HTTP. |

LAN and compatible connections default to `/v1/chat/completions`. The standard paths are listed in [the field contract](docs/field-contract.md). To allow an additional deployment, set `AIT_PULSE_MODEL_PATH` to its exact path (for example `/lab/v2/chat/completions`) on the Control host before starting Pulse.

Sending to a model includes your question and recent conversation on that connection. Sharing the previewed summary is optional. It contains counts only. Do not type confidential data or keys into questions. Changing providers clears the key and sharing choice. Clear or close the conversation to discard its messages. Answers are displayed as text and cannot change the plan.

A cyan sweep indicates active execution. Amber pulses indicate that the program has finished and the experiment awaits confirmation. Both keep the running task color and time span. With reduced motion, colored borders distinguish the two states.

## What it does

- **Control console (`AIT-Pulse`)**: Import 4-column `.xlsx` plans, edit task durations/intervals/parallel groups, manage reusable `.aitprofile` scene rosters and `.aitseq` sequences, track seven scheduling and execution states with undo/redo, and explore the built-in 16-task synthetic light show rehearsal at 12:30 with two interference scopes.
- **Sync server (`AIT-Pulse-Server`)**: Local HTTPS/TLS synchronization hub with pairing codes, certificate fingerprint pinning, Lead/Operator/Viewer roles, live revision fan-out, and JSON/SQLite backup & restore.
- **Read-only board (`AIT-Pulse-Board`)**: Fullscreen or multi-monitor display client with enforced read-only permissions at both native IPC and API layers.

## What it does not do

- The default workflow stays local. An explicitly configured assistant model receives a question and an optional user-approved session summary.
- Does not grant write authority to Board/Viewer clients.
- Does not bundle third-party Python or Microsoft Visual C++ runtimes inside Git history (provisioned cleanly at build time per `app/THIRD-PARTY.txt`).

## Build from source (Windows x64)

Prerequisites: PowerShell 7+, Git, Node.js 22.12+, Rust 1.85+ (MSVC toolchain), Python 3.11+ (with `openpyxl`, `defusedxml`; plus `cryptography` for Server), .NET Framework 4.x `csc.exe` (for optional SCM worker), and NSIS 3.x (for optional installers).

1. **Build shared packages (`@ait/ait-ui@0.3.0` and `@ait/ait-sdk@0.3.0`)**:

```powershell
# Build from pinned GitHub tags with LF checkouts and verify both archives
./bootstrap.ps1

# Import prebuilt archives. Add -Offline when the npm cache is complete.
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

- `@ait/ait-ui` `0.3.0` ([OpenAstronautics/ait-ui](https://github.com/OpenAstronautics/ait-ui), Apache-2.0)
- `@ait/ait-sdk` `0.3.0` ([OpenAstronautics/ait-sdk](https://github.com/OpenAstronautics/ait-sdk), Apache-2.0)
- Shared Evergreen WebView2 runtime on Windows 10/11 x64
- Third-party component licenses: [app/THIRD-PARTY.txt](app/THIRD-PARTY.txt)

## Architecture & docs

- [ARCHITECTURE.md](ARCHITECTURE.md) (AIT-4L v0.3.0 pinned at `dc5ba6feebb8`)
- [docs/AIT-MERIDIAN.md](docs/AIT-MERIDIAN.md)
- [user/USER-MODE.md](user/USER-MODE.md)

## License and data

Licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE). All built-in demo plans (`app/samples/demo.*`), templates, and QA fixtures are 100% synthetic.
