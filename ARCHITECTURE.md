# AIT Pulse Architecture

- **Product:** AIT Pulse (Control Console, Server Manager, Read-Only Board)
- **Product level:** L2 Engineering App
- **Repository:** `https://github.com/OpenAstronautics/ait-pulse`
- **License:** Apache-2.0
- **AIT-4L standard commit:** `dc5ba6feebb8302187e3bece629d9853be0b6353` ([AIT-4L v0.3.0](https://github.com/OpenAstronautics/AITSoftwareCollection/blob/dc5ba6feebb8302187e3bece629d9853be0b6353/standards/FOUR-LAYER-APPLICATION-ARCHITECTURE.md))

## Layer map

| AIT-4L Layer | Source Paths / Packages | Notes |
| --- | --- | --- |
| **PRODUCT** | `app/*.py`, `app/web/*.{html,js,css}`, `exchange.js`, `app/samples/demo.*`, `app/templates/` | Test-day scheduling model, Excel/JSON/`.aitseq`/`.aitprofile` exchange, SQLite persistence, TLS sync center, and role authorization. |
| **UI** | `@ait/ait-ui` (`v0.3.0`) via `desktop.jsx` -> `app/web/shared.{js,css}` | Frameless window chrome, theme tokens, about panel, record list, and menu primitives. |
| **PLATFORM** | `@ait/ait-sdk` (`v0.3.0`) via `desktop.jsx` | Window caption/role adapters, system color observer, duration parsing, and scoped preference IDs. |
| **HOST** | `host/`, `user/`, `PulseService.cs` | Tauri 2 / Rust desktop hosts with strict per-window command allowlists, SHA-256 payload verification, and Windows Job Object sidecar supervision. |

## Roles and deployment boundaries

1. **Control (`AIT-Pulse`)**: Local single-operator scheduling or authenticated Lead/Operator client connected to a Pulse Server.
2. **Server (`AIT-Pulse-Server`)**: Central TLS sync server and management UI. Supports user-session mode (`user/`) verified without administrator elevation, and an optional Windows SCM service wrapper (`PulseService.cs` / `setup.nsi`, which requires separate administrator-level deployment verification).
3. **Board (`AIT-Pulse-Board`)**: Strictly read-only display client enforced in both Rust IPC allowlists and Python API authorization (`403` on mutations).
