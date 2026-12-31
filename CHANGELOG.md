# AIT Pulse changelog

English · [简体中文](CHANGELOG.zh-CN.md) · [README](README.md)

Version headings describe source milestones. Only a Git tag identifies a tagged revision. This log covers changes since v0.5.7.

## 0.7.2 · Unreleased

- Automatic backups take a read-only catalog snapshot in batches. Session files are rebuilt up to the captured revision. Live reads, edits and session changes can continue while the backup is copied. A changed inventory triggers a new capture.
- The center verifies the backup and session history before replacing a file or rotating older backups. A failed copy leaves the previous backup intact. Restore, delete and clear requests are rejected while automatic backup is active. Manual backup remains exclusive.
- Before admitting a remote edit, the center rechecks authorization, revision and elapsed time. Edits that have already waited four seconds are rejected. An admitted transaction still commits or rolls back.
- After a lost receipt, an unchanged retry in the same window, session and connection reuses the request ID and original payload. Check the live revision first. Reconnection alone does not resubmit.
- Updated the Windows and Linux mDNS dependency to zeroconf 0.149.16 and pinned the platform-specific wheels. Rebuild both deployments to pick up the change.
- Archive access now builds canonical filenames from validated IDs. Recovery selects an existing entry in the local recycle directory. Loopback health checks validate the test certificate and its fingerprint.
- Added regression coverage for delayed and interrupted backups, restore consistency, simultaneous edits, stale writes and duplicate submissions. See [backup details](docs/online-backup-072.md).

**Upgrade guidance.** Stop the old center and preserve its entire data directory before migrating. Use a separate directory to test restore. Keep credentials, configuration, certificates and recycle data separately from application backups. Do not point two centers at the same files.

## 0.7.1

- Reduced startup contention when paired clients start before Server. Address lookup and the first scheduled backup no longer hold up initial state reads. Clients validate the remembered server identity before accepting data. See [startup recovery](docs/recovery-071.md).

## 0.7.0

- Added a draft, start, pause, resume, finish and abort workflow. Each started test gets its own SQLite recording with a revision history. Session phase and task status are independent.
- Reorganized Server around the live test, history, read-only imports and maintenance. Added single-session export, replay, whole-center application backups and interrupted-restore recovery. Earlier single-frame archives remain static snapshots.

## 0.6.6

- Separated network modes in Server, added configuration conflict checks and introduced session archive management. Updated display confirmation and recovery timing to distinguish received data from a rendered frame.

## 0.6.5

- Shortened reconnection for Control and Board, including polling, subscription and stale-response handling. See [connection recovery](docs/recovery-065.md).

## 0.6.4

- Improved the readiness probe, local bridge and client startup sequence when the center is temporarily unavailable.

## 0.6.3

- Added UTC and selected-zone task entry, date rollover and daylight-saving checks. The exchange time basis stays compatible.

## 0.6.2

- Enabled combined IP, mDNS, enterprise DNS and router DNS access. Unified time settings and added system, UTC and region display zones per terminal.

## 0.6.1

- Added UTC seconds, selectable counter bases and NTP monitoring or in-app synchronization. See [time settings](docs/site-time.md).

## 0.6.0

- Added browser Control and Board, an opt-in restricted hall and a Linux container center. Retained the local workspace, built-in lobby and paired Windows clients.

## 0.5.8

- Combined task editing, sequence state, warnings and interference into a single revision with undo on compatible centers. Tightened browser session handling and model endpoint restrictions.

## 0.5.7

- Unified dialogs, added independent view preferences, the workload navigator, interference overlays, reusable test libraries, sidebar conversations, language selection and the read-only MCP adapter.
