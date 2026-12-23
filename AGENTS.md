# AIT Pulse Repository Instructions

- Keep real operational schedules, real participant rosters, credentials, local SQLite databases, certificates, build logs, and third-party runtime binaries out of Git.
- Keep Control (`AIT-Pulse`), Server (`AIT-Pulse-Server`), and Board (`AIT-Pulse-Board`) aligned on the single version in `package.json` (`bundle.mjs` enforces parity).
- Use completely synthetic data in demos (`app/samples/demo.*`) and QA suites (`qa/`).
- Pin shared UI/SDK dependencies in `libraries.json` and `package-lock.json`.

## AIT-4L Ownership

AIT Pulse is an **L2 Engineering App** under the pinned [AIT-4L v0.3.0 standard](https://github.com/OpenAstronautics/AITSoftwareCollection/blob/26a4ace93a57af8e35d4872b6b0fd541b0fd33d2/standards/FOUR-LAYER-APPLICATION-ARCHITECTURE.md). See [ARCHITECTURE.md](ARCHITECTURE.md). Keep schedule data models, exchange parsers, sync server, and authorization in **PRODUCT** (`app/`, `exchange.js`), consume generic UI primitives from `@ait/ait-ui`, use typed contracts from `@ait/ait-sdk`, and keep Tauri/Rust commands narrow and role-allowlisted in **HOST** (`host/`, `user/`).
