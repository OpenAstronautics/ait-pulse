# AIT Meridian — Desktop Design & Exchange Notes

AIT Meridian is the desktop interaction layout used by AIT Pulse 0.4.2, built on top of `@ait/ait-ui` (`v0.1.0`) and `@ait/ait-sdk` (`v0.1.0`).

## Layout and themes

- Frameless window title bar with menu triggers, contextual command bar, collapsible left navigation rail, central Gantt/table workspace, contextual inspector, and themed status footer.
- Supports `system`, `light`, `dark`, `nasa`, and `oled` appearances; defaults to following Windows OS light/dark mode with independent preferences per role.

## Exchange formats (`.aitseq` and `.aitprofile`)

Both formats are UTF-8 JSON with top-level `format`, `version`, and `data` fields and contain no credentials, endpoints, tokens, or machine paths:

- **`.aitseq`** (`ait.sequence`, version `1`, <= 4 MiB, 1–500 tasks): portable task sequence with manual ordering and shared parallel slots. Execution statuses and timestamps are stripped on export and reset on import into a new draft.
- **`.aitprofile`** (`ait.profile`, version `2`, <= 64 KiB): reusable scene profile containing display metadata and optional participant roster (`teamOptions`, <= 500 chars) separated from per-task defaults (`defaultTeam`). Backward-compatible with version `1`.

## License

Licensed under Apache-2.0. See [LICENSE](../LICENSE) and [app/THIRD-PARTY.txt](../app/THIRD-PARTY.txt).
