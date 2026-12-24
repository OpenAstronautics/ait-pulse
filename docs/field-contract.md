# Pulse 0.5.0 field workflows

## Display and execution

Each Control, built-in Board, and standalone Board stores its own display preferences. Changing the view, sorting, time window, scale, columns, or rotation does not change the plan. The time navigator, axis and rows use the same visible time interval. The stepped line represents the count of tasks whose scheduled or extended effective intervals overlap each instant. It is not a measurement of external test software activity. The hatched overlays indicate registered interference intervals and their task or team scope.

An in-progress task retains its planned duration and extends its displayed end when the center clock passes the planned end. The execution end is recorded when the task leaves in-progress. The blue running state is independent of the program sequence state: running program (rotating border), program completed and awaiting confirmation (pulse), paused, aborted, idle and unknown. Unscheduled and deferred tasks have no current slot and can be scheduled later. A deferred task is excluded from automatic arrangement.

The reusable project library accepts a ZIP containing a root-level library.json. For example,

```json
{"format":"ait.task-library","version":1,"title":"Example library","items":[{"id":"example-01","name":"Synthetic test","team":"Example team","minutes":30,"note":""}]}
```

The library is local to Control; adding selected items creates separate unscheduled tasks in the authoritative plan. Use unique IDs across packages. No archive contents are extracted to disk.

## Connection compatibility

The product version identifies the installed binary independently of the wire protocol and information schema. The center advertises supported ranges and capabilities in GET /api/hello. A 0.5.0 center accepts protocol/schema 1.0 and 1.1. Clients advertise X-Pulse-Protocol and X-Pulse-Schema. Missing headers are treated as 1.0. A 1.0 display receives a projected snapshot with the five legacy statuses. Modern-only fields and operations require negotiated capabilities. An unsupported major or minor returns a request error. The new client can read and operate the basic functions of a 0.4.x center; new mutations depend on advertised capabilities.

Use a paired terminal's bearer token over the existing certificate-pinned HTTPS channel. GET /api/state returns the authorized snapshot. GET /api/events?after=0 returns up to 100 ordered events for authorized write-capable roles. POST /api/change retains existing revision, session, request identifier and role checking. The taskMeta operation accepts warning, risk, pinned, highlight, externalSequence and sequenceState. A sequenceEvent operation accepts an id and an event object:

```json
{"type":"sequence.finished","sequenceId":"example-sequence","runId":"example-run","at":"2026-12-25T10:15:00+08:00"}
```

Use sequence.started, sequence.paused, sequence.finished or sequence.aborted; the external sequence ID must have been mapped to the task. A lead/admin is required for external sequence events. The external testing application is authoritative for program events; Pulse's experiment status remains a separate human-controlled field.

## MCP and assistant

The installed runtime includes mcp.py, an MCP stdio adapter exposing read-only pulse_snapshot and pulse_interference tools. Configure the environment variables PULSE_CENTER (HTTPS URL), PULSE_PIN (center fingerprint), PULSE_TOKEN (paired terminal token) through the MCP host's secret/configuration mechanism. Launch runtime/python.exe -B mcp.py. The adapter checks the certificate pin before sending the token. It never changes task execution state.

The Control dock provides independent tabs for task details, AI conversations, test library, summaries and history. The built-in local query mode works offline. The optional model connection accepts a user-configured OpenAI-compatible chat-completions URL and model. Credentials and conversation state remain in the tab's memory. The user explicitly chooses whether to send a current-session summary; no model request occurs in local mode.

## Language

Control, Board and Server expose a language setting (system, zh-CN, en). Catalogs are kept in the shared frontend i18n.js module. Add another catalog through I18n.register and include its locale in the preference validation and selection controls. Plan names, test content and external data stay in their original language. Current catalogs cover the main workflows and common interface labels; detailed legacy help and some dynamic messages are pending complete translation.
