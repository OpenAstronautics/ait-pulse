# Pulse 0.5.3 field workflows

## Display and execution

Control, built-in Board and standalone Board keep independent display preferences. The top track summarizes concurrency over the day or a rolling number of hours. Its handles select the interval expanded in the timeline below. A three-hour window on a twelve-hour overview occupies one quarter of the track. Drag the handles to zoom, drag the selection to pan, or drag an empty area to select another range. Double-click to fit the plan. The lower header displays time ticks and interference bands. Dates, interference and current-time markers use each scale independently.

Concurrency counts overlapping scheduled or extended intervals in the open plan, including each task once, with exclusive end times. External software activity is reported separately. A running sequence has a repeating light sweep. A finished sequence awaiting human confirmation pulses. Reduced motion disables both effects.

The user-session manager queries local readiness before requesting a summary. Once the endpoint is published it verifies the loopback TLS connection and admin identity through GET /api/me. A missing descriptor, a stale endpoint and a ready center are distinct states. Ordinary terminal reads still retry on connection loss. Writes during downtime cannot fall back to a local plan.

An in-progress task retains its planned duration and extends its displayed end when the center clock passes the planned end. The execution end is recorded when the task leaves in-progress. The blue running state is independent of the program sequence state: running program (rotating border), program completed and awaiting confirmation (pulse), paused, aborted, idle and unknown. Unscheduled and deferred tasks have no current slot and can be scheduled later. A deferred task is excluded from automatic arrangement.

The reusable project library accepts a ZIP containing a root-level library.json. For example,

```json
{"format":"ait.task-library","version":1,"title":"Example library","items":[{"id":"example-01","name":"Synthetic test","team":"Example team","minutes":30,"note":""}]}
```

The library is local to Control; adding selected items creates separate unscheduled tasks in the authoritative plan. Use unique IDs across packages. No archive contents are extracted to disk.

## Connection compatibility

The product version identifies the installed binary independently of the wire protocol and information schema. The center advertises supported ranges and capabilities in GET /api/hello. A 0.5.3 center accepts protocol/schema 1.0 and 1.1. Clients advertise X-Pulse-Protocol and X-Pulse-Schema. Missing headers are treated as 1.0. A 1.0 display receives a projected snapshot with the five legacy statuses. Modern-only fields and operations require negotiated capabilities. An unsupported major or minor returns a request error. The new client can read and operate the basic functions of a 0.4.x center; new mutations depend on advertised capabilities.

Use a paired terminal's bearer token over the existing certificate-pinned HTTPS channel. GET /api/state returns the authorized snapshot. GET /api/events?after=0 returns up to 100 ordered events for authorized write-capable roles. POST /api/change retains existing revision, session, request identifier and role checking. The taskMeta operation accepts warning, risk, pinned, highlight, externalSequence and sequenceState. A sequenceEvent operation accepts an id and an event object:

```json
{"type":"sequence.finished","sequenceId":"example-sequence","runId":"example-run","at":"2026-12-25T10:15:00+08:00"}
```

Use sequence.started, sequence.paused, sequence.finished or sequence.aborted; the external sequence ID must have been mapped to the task. A lead/admin is required for external sequence events. The external testing application is authoritative for program events; Pulse's experiment status remains a separate human-controlled field.

## MCP and assistant

The installed runtime includes mcp.py, an MCP stdio adapter exposing read-only pulse_snapshot and pulse_interference tools. Configure the environment variables PULSE_CENTER (HTTPS URL), PULSE_PIN (center fingerprint), PULSE_TOKEN (paired terminal token) through the MCP host's secret/configuration mechanism. Launch runtime/python.exe -B mcp.py. The adapter checks the certificate pin before sending the token. It never changes task execution state.

The Control toolbar opens task details, AI conversations, the test library, a summary or the activity log. Select the active tool again to collapse its panel. Each AI conversation keeps its own draft and history while switching tools. The built-in local query mode works offline. The optional model connection accepts a user-configured OpenAI-compatible chat-completions URL and model. Credentials and conversation state remain in the individual conversation's memory. The user explicitly chooses whether to send a current-session summary; no model request occurs in local mode.

## Language

Control, Board and Server expose a language setting (system, zh-CN, en). Catalogs are kept in the shared frontend i18n.js module. Add another catalog through I18n.register and include its locale in the preference validation and selection controls. Plan names, test content and external data stay in their original language. English and Simplified Chinese cover the main window, detached tools, help, prompts, manager, pairing and board. The workbook interchange headings and field names stay stable across languages. Synthetic task labels are localized for display only.

## Reusing the assistant and sizing policy

The local 0.2.0 archives are pinned by commit, SHA-256 and npm integrity in libraries.json. Use
bootstrap.ps1 with -VendorDir before building this local candidate. These are local prerelease inputs.
The SDK Host crate used by Toolbox is unchanged. The renderer in desktop.jsx subscribes to an independent
SDK session per conversation and mounts the shared UI panel. The product supplies localized labels,
offline queries and the authorized model adapter. A provider change starts a new outbound history.
Cancelling abandons the renderer request and ignores a late reply. It cannot recall an already sent prompt.

Use the logical work area, cap initial size at 96% of width and 94% of height, and clamp minimums to
the same limits. The web host calls fitWindow. The native host uses window_limits with the target
monitor scale, including the secondary monitor for the built-in board. Each detached tool keeps its
own caption and scrollable body. The settings page splits navigation and content into separate scrolling
regions. Use qa/locale-layout.cjs for viewport, dock, timeline and localization regression checks.

The demo contains only generated shapes, lettered groups and synthetic identifiers. The gold band
applies to all groups and the violet band applies to B and C. The same ranges are drawn on the navigator,
axis, task rows, grouped slots and lanes. No existing workspace is rewritten when the sample changes.
