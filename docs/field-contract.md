# Pulse 0.5.8 field workflows

## Built-in board and scene profiles

Settings → Board display edits an isolated draft for the built-in board. Display & paging, Time range, Sizing and Order & markers use the same preferences as the board. Apply to board writes the changed fields to the local board preference file, then broadcasts the accepted values. Control and standalone displays keep their own settings. The board's direct display controls remain available.

Scene profiles uses a bounded list with one toolbar and a separate editor. Select any rows to delete, select exactly one to edit, export or set the default. Double-click a row to open it. The context menu follows the current selection. New test days inherit the default profile. Wide panes place library and editor side by side. Narrow panes stack them and let field groups reflow. The shared layout rules are supplied by the pinned ait-ui desktop stylesheet.

## Interference sources

The legend identifies each source by task number and name. Click to emphasize a single source, then click again to restore the other bands. The matching task carries a numbered marker and an outline. In a merged slot the child row takes precedence when expanded. A lane can contain multiple sources. Each affected row clips a moving highlight travelling away from the nearest visible instance of the source. Affected rows retain their hatch patterns. Hidden sources do not create waves on other pages. Turning off interference waves or motion, or enabling reduced motion in Windows, preserves the static markers. The overview and header remain static.

## Display and execution

Control, built-in Board and standalone Board keep independent display preferences. The upper track shows concurrency and interference over the full day or a rolling window. The default shows the last eight hours and the next four. The detail view shows the last two hours and the next hour. The linked setting keeps the same ratio on both scales. Unlink them to specify separate durations on each side of now. Existing past-only preferences retain a zero future span. The overview handles select the interval expanded in the timeline below. A three-hour window on a twelve-hour overview occupies one quarter of the track. Drag the handles to zoom, drag the selection to pan, or drag an empty area to select another range. Drag the lower axis or use the arrows to pan. Manual navigation freezes both scales. Locate now resumes tracking with the chosen duration. Board users can opt into timed resumption. Double-click to fit the plan. On a different test day the relative mode shows the plan instead of following an unrelated clock.

During edits Control pans within 40 pixels of either edge. Dragging keeps the original time scale and pointer anchor. By default the finished edit leaves at least ten percent of the visible span on each side of the selection, bounded to 5–60 minutes where possible. An explicit margin overrides that rule. Cancelled or rejected changes restore the previous view. Only committed edits change the schedule. The lower header displays time ticks and interference bands. Dates, interference and current-time markers use each scale independently.

Concurrency counts overlapping scheduled or extended intervals in the open plan, including each task once, with exclusive end times. External software activity is reported separately. A running sequence has a repeating light sweep. A finished sequence awaiting human confirmation pulses. Reduced motion disables both effects.

The user-session manager queries local readiness before requesting a summary. Once the endpoint is published it verifies the loopback TLS connection and admin identity through GET /api/me. A missing descriptor, a stale endpoint and a ready center are distinct states. Ordinary terminal reads still retry on connection loss. Writes during downtime cannot fall back to a local plan.

An in-progress task retains its planned duration and extends its displayed end when the center clock passes the planned end. The execution end is recorded when the task leaves in-progress. The blue running state is independent of the program sequence state: running program (left-to-right charging sweep), program completed and awaiting confirmation (pulse), paused, aborted, idle and unknown. Unscheduled and deferred tasks have no current slot and can be scheduled later. A deferred task is excluded from automatic arrangement.

The reusable project library accepts a ZIP containing a root-level library.json. For example,

```json
{"format":"ait.task-library","version":1,"title":"Example library","items":[{"id":"example-01","name":"Synthetic test","team":"Example team","minutes":30,"note":""}]}
```

The library is local to Control; adding selected items creates separate unscheduled tasks in the authoritative plan. Use unique IDs across packages. No archive contents are extracted to disk.

## Connection compatibility

The product version identifies the installed binary independently of the wire protocol and information schema. The center advertises supported ranges and capabilities in GET /api/hello. A 0.5.8 center accepts protocol/schema 1.0 and 1.1. Clients advertise X-Pulse-Protocol and X-Pulse-Schema. Missing headers are treated as 1.0. A 1.0 display receives a projected snapshot with the five legacy statuses. Modern-only fields and operations require negotiated capabilities. An unsupported major or minor returns a request error. The new client can read and operate the basic functions of a 0.4.x center; new mutations depend on advertised capabilities.

Use a paired terminal's bearer token over the existing certificate-pinned HTTPS channel. GET /api/state returns the authorized snapshot. GET /api/events?after=0 returns up to 100 ordered events for authorized write-capable roles. POST /api/change retains existing revision, session, request identifier and role checking. The taskMeta operation accepts warning, risk, pinned, highlight, externalSequence and sequenceState. A sequenceEvent operation accepts an id and an event object:

```json
{"type":"sequence.finished","sequenceId":"example-sequence","runId":"example-run","at":"2026-12-25T10:15:00+08:00"}
```

Use sequence.started, sequence.paused, sequence.finished or sequence.aborted; the external sequence ID must have been mapped to the task. A lead/admin is required for external sequence events. The external testing application is authoritative for program events; Pulse's experiment status remains a separate human-controlled field.

## MCP and assistant

The installed runtime includes mcp.py, an MCP stdio adapter exposing read-only pulse_snapshot and pulse_interference tools. Configure the environment variables PULSE_CENTER (HTTPS URL), PULSE_PIN (center fingerprint), PULSE_TOKEN (paired terminal token) through the MCP host's secret/configuration mechanism. Launch runtime/python.exe -B mcp.py. The adapter checks the certificate pin before sending the token. It never changes task execution state.

Control has a horizontal tab strip in the right sidebar. Use + to search for a task or tool, open a new conversation, browse the library, review the summary or history, or return to a recent tab. Tabs can be closed individually. Expand the sidebar for focused work, or collapse it to give the full width back to the timeline. Each AI conversation keeps its own draft and history while switching tools. The built-in local query mode works offline. The optional model connection accepts a user-configured OpenAI-compatible chat-completions URL and model. Credentials and conversation state remain in the individual conversation's memory. The user explicitly chooses whether to send a current-session summary; no model request occurs in local mode.

LAN and compatible destinations accept `/chat/completions` with no prefix or with `/v1`, `/api`, `/api/v1`, `/openai`, `/openai/v1` or `/v1/openai`. The host can allow one additional exact path ending in `/chat/completions` through `AIT_PULSE_MODEL_PATH`. This setting cannot supply a host, query, credentials or fragment. The same address and transport checks apply to every path.

## Language

Control, Board and Server expose a language setting (system, zh-CN, en). Catalogs are kept in the shared frontend i18n.js module. Add another catalog through I18n.register and include its locale in the preference validation and selection controls. Plan names, test content and external data stay in their original language. English and Simplified Chinese cover the main window, detached tools, help, prompts, manager, pairing and board. The workbook interchange headings and field names stay stable across languages. Synthetic task labels are localized for display only.

## Reusing the assistant and sizing policy

The UI v0.3.0 and SDK v0.3.0 source tags are pinned by commit, archive SHA-256 and npm integrity in libraries.json.
Run `./bootstrap.ps1` to build the archives from clean LF checkouts. Use `-VendorDir` for prebuilt archives.
The SDK Host crate used by Toolbox is unchanged. The renderer in desktop.jsx subscribes to an independent
SDK session per conversation and mounts the shared UI panel. The product supplies localized labels,
offline queries and the authorized model adapter. A provider change starts a new outbound history.
Cancelling abandons the renderer request and ignores a late reply. It cannot recall an already sent prompt.

Use the logical work area, cap initial size at 96% of width and 94% of height, and clamp minimums to
the same limits. The web host calls fitWindow. The native host uses window_limits with the target
monitor scale, including the secondary monitor for the built-in board. Each detached tool keeps its
own caption and scrollable body. The settings page splits navigation and content into separate scrolling
regions. Use qa/locale-layout.cjs for viewport, dock, timeline and localization regression checks.

The synthetic light show rehearsal uses lettered zones and a fixed 12:30 scenario clock. The gold band
applies to all groups and the violet band applies to B and C. The same ranges are drawn on the navigator,
axis, task rows, grouped slots and lanes. No existing workspace is rewritten when the sample changes.
## Board layout and clock semantics

Both header separators belong to the axis grid. Move a separator to resize its adjacent column,
use arrow keys for 10 px steps (Shift for 1 px), or double-click it to restore automatic sizing.
Board status defaults to 132 CSS pixels at normal type scale, with a 104 px manual minimum.
The wider control column also contains the editing actions. Preferences stay local to each role.

The board subtracts the navigator and header from its viewport and computes a row limit from
the remaining height, text scale, density and optional row height. When all running rows can repeat
and still leave one rotating slot, they repeat on each task page. The remaining rows are split into
the fewest possible pages. Each receives the integer quotient, with one extra row on each of the
first remainder pages. Focus lookup uses these same boundaries. The largest page sets row height.

New built-in rehearsals include an optional integer `demoMinute` (750 minutes after midnight) on
the sample plan and its read-only projection. It determines task timestamps, alignment, load and
the scan line. The Beijing clock, connection checks and audit log still use wall time. Ordinary
plans ignore this field. Older samples without the field retain their original clock behavior.
The displayed bar stretches for overtime. The editor, planned boundary and export retain the
original slot. The synthetic D07 slot ends at 12:15 and its displayed end is 12:30.

## Combined task editing

Centers advertising `task-edit-v2` accept the optional taskFields object on create and edit. It uses the existing taskMeta allowlist. The server validates both parts in one transaction and writes one revision and one undo entry. Shared-slot schedule changes keep their original group semantics. Program and interference fields apply only to the edited task. Older centers keep their existing edit and taskMeta requests. Combined changes require a center upgrade or separate saves.
