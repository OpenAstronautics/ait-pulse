<p align="center"><img src="app/assets/brand/ait-pulse.svg" width="96" height="96" alt="AIT Pulse"></p>

<h1 align="center">AIT Pulse</h1>
<p align="center"><em>Local-first test-day schedule coordination, live Gantt control, and read-only progress display</em></p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

## 0.7.2 · Unreleased

AIT Pulse is part of the [AIT Software Collection](https://github.com/OpenAstronautics/AITSoftwareCollection). This is the source for Control, Server and Board. **0.7.2 has no release tag or published installer.** See the [changelog](CHANGELOG.md) and [deployment guide](deploy/README.md) (Chinese).

## Choose a workspace

| Where you work | How to start |
| --- | --- |
| One Windows PC | Open Control (`AIT-Pulse`) with its local workspace. Load the synthetic rehearsal or import a four-column Excel plan. Open the built-in lobby on a second display. |
| A shared test | Start one Windows user center, Windows service or Linux container. In Server, verify the HTTPS address and fingerprint. Issue a separate one-time code for each Lead, Operator or Viewer. On a native client, verify the fingerprint before pairing. |
| A browser | Use the center's trusted HTTPS address with `/control` for controllers or `/board` for viewers. Sign out when finished. The optional `/hall` projection requires no code once explicitly enabled. |

The Lead publishes the live plan. Operators edit within their permissions. Board is read-only and keeps its own view, time range and display settings. The restricted hall exposes counts, dates, numbers, status and timing to anyone who can reach it. Review any optional aliases before enabling them.

One center owns the live data. Never share a writable data directory between centers. A disconnected client stops remote writes and retains the selected source. Local workspaces do not merge automatically. IP, mDNS, enterprise DNS and router DNS can be combined. Verify the listener, firewall, name resolution and certificate coverage separately. The parallel launcher and example Compose port binding default to loopback.

## Run and review a test

1. Prepare a draft. Edit task times, parallel groups, execution state, warnings and interference. Reuse an `.aitprofile` roster or an `.aitseq` sequence. Use the workload overview to explore the schedule. Choose **Locate now** to resume tracking after manual navigation.
2. Start the test as Lead. Server records the session in `sessions/<id>.sqlite` and indexes it in `catalog.sqlite`. A draft alone does not create an executed session. Pause and resume as needed. Resolve running work before finishing normally, or record the reason for aborting.
3. Review an ended session without replacing the live display. Export an individual session for review or import a compatible Pulse archive up to 32 MiB. Imports stay read-only under `imported/`. Archives may contain task names, teams and notes. Access credentials are stored separately.

Each terminal follows its system time zone by default. Task entry accepts UTC or the selected display zone. Exchange keeps the UTC+08:00 plan basis. The center can monitor or apply NTP offsets inside Pulse without changing the OS clock. See [time settings](docs/site-time.md).

### Backups and missing receipts

Automatic backups capture a consistent revision while reads and writes continue. If the backup captured R1 and live activity reached R6, restoring that backup returns R1. Later revisions require a later backup. Validation precedes replacement and retention. Manual backups and restore remain exclusive. Wait for automatic backup to finish before restoring, deleting or clearing archives.

If a save receipt is missing, check the latest plan and revision first. An unchanged retry in the same window, connection and session reuses the original request. Reconnecting does not resend the edit automatically. After a reload, a source change or a new pairing, verify the result before submitting again.

For migration, stop the center and preserve its full protected directory, including configuration, credentials, certificates and recycle data. A session export or application backup alone cannot migrate the whole server. Test restoration in isolation. See [online backup](docs/online-backup-072.md) and [startup recovery](docs/recovery-071.md) (Chinese).

## Model connections and task activity

Open a side chat from the Control sidebar. Local queries can summarize the current workload, selected tasks and interference without a model. For inference, select a provider and enter its connection details. No credentials are bundled.

| Connection | Configuration |
| --- | --- |
| DeepSeek LAN | Enter the private IPv4 or loopback base URL and the model identifier configured by your administrator. The server must expose OpenAI-compatible Chat Completions. Prefer HTTPS. Plain HTTP exposes the entire exchange, including any key, on the network. |
| DeepSeek API | Supply a DeepSeek key and an available model. The destination is fixed to [DeepSeek Chat Completions](https://api-docs.deepseek.com/). |
| OpenAI GPT | Supply an OpenAI API key and an available GPT model. Pulse uses the [Responses API](https://developers.openai.com/api/docs/guides/text) with `store: false`. API billing is separate from ChatGPT subscriptions. |
| Compatible | Use a public HTTPS base or Chat Completions endpoint. Loopback also accepts HTTP. Choose DeepSeek LAN for a private IPv4 server. |

LAN and compatible connections default to `/v1/chat/completions`. The standard paths are listed in [the field contract](docs/field-contract.md). To allow an additional deployment, set `AIT_PULSE_MODEL_PATH` to its exact path (for example `/lab/v2/chat/completions`) on the Control host before starting Pulse.

Sending to a model includes your question and recent conversation on that connection. Sharing the previewed summary is optional. It contains counts only. Do not type confidential data or keys into questions. Changing providers clears the key and sharing choice. Clear or close the conversation to discard its messages. Answers are displayed as text and cannot change the plan.

A cyan sweep indicates active execution. Amber pulses indicate that the program has finished and the experiment awaits confirmation. Both keep the running task color and time span. With reduced motion, colored borders distinguish the two states.

## Check the source

Use Python 3.11 and Node.js 24 from the repository root. The first command needs no packaged runtime, GUI or npm installation. The Windows loopback tests also need certificate dependencies in an isolated Python environment.

```powershell
python -B qa/source-checks.py
python -m pip install --only-binary=:all: cryptography==51.0.1 cffi==2.1.1 pycparser==3.12
python -B qa/source-checks.py --tls-only
```

[Pulse CI](.github/workflows/ci.yml) runs source regressions on Linux (Python 3.12) and Windows (Python 3.11). Both jobs verify the platform wheel hashes and run `python -B qa/mdns-loopback.py` using only the loopback interface. Windows adds TLS recovery and concurrent writes. GitHub manages CodeQL separately. These checks cover synthetic scenarios. Qualify the actual network, certificates, Windows service installation and signed packages separately.

## Build and deploy

For Windows x64, use PowerShell, Git, Node.js with npm, Python 3.11, Rust with MSVC and the Windows SDK, the .NET Framework x64 C# compiler and WebView2. Bootstrap verifies the shared package archives against [libraries.json](libraries.json). It can also use `-VendorDir` for prebuilt tarballs or `-SharedRoot` for clean pinned LF checkouts. Add `-Offline` for a populated local cache.

```powershell
./bootstrap.ps1
node bundle.mjs
node --test qa/exchange.test.mjs
```

Provision an app-local Windows x64 Python runtime under `app/runtime` with openpyxl 3.1.5, et_xmlfile 2.0.0 and defusedxml 0.7.1. Put the Server certificate and discovery packages in `app/server-extra`. Follow the [component inventory](app/THIRD-PARTY.txt) and [discovery pins](deploy/requirements-win-discovery.txt). Run `./build.ps1 -RunTests` to build the desktop binaries and run the Rust tests. The runtimes and binary payloads are excluded from Git.

For the Linux amd64 center, follow the [image build instructions](deploy/README.md#源码构建) and use a persistent volume per center with [Compose](deploy/compose.yaml). Retain the existing project and volume names on upgrades.

## Project references

- [Architecture](ARCHITECTURE.md) · [AIT Meridian](docs/AIT-MERIDIAN.md) · [Windows user mode](user/USER-MODE.md)
- [Field workflows and compatibility](docs/field-contract.md) · [ait-ui 0.3.0](https://github.com/OpenAstronautics/ait-ui) · [ait-sdk 0.3.0](https://github.com/OpenAstronautics/ait-sdk)
- [Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [Third-party licenses](app/THIRD-PARTY.txt)

The built-in demonstration, templates and QA fixtures use synthetic data.
