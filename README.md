# Family Tasks for Home Assistant (`family_tasks`)

One shared task board for the family inside Home Assistant, with visibility per task.
The integration stores everything on your own Home Assistant server.

**Languages:** German and English. The interface follows the language of each person's Home Assistant
profile (German for German, English otherwise). Push messages and the sidebar title follow the system
language. Some error messages returned to AI tools are German.

## Features

- Six views: board (to do, in progress, waiting, done; drag with mouse or finger), «for you», schedule, list, ideas, archive
- Every task has a fixed number (`AUF-12`) and its own address (`/family-tasks/AUF-12`)
- «Copy link» uses the address that also works on the go: your external URL if you set one, otherwise your own Home Assistant Cloud (Nabu Casa) address, otherwise the one you have open
- Links between tasks («blocks», «relates to»), shown only to people who can see both
- Description (Markdown), checklist, channels (where you talk to whom), labels, assignees, due date, follow-up date, priority, comments and history
- Recurring tasks, push reminders through the Companion app
- `@name` in a comment notifies that person with a push message that opens the task; people who cannot see the task are not offered and get nothing
- Ideas are tasks with the label `idea` (or `idee`)
- Filters by keyword, person, visibility, date and label
- MCP endpoint `/api/family_tasks/mcp` for accounts without admin rights
- Follows the [Atlassian Design System](https://atlassian.design/design-system), light and dark with your Home Assistant theme

## Who sees what

| Visibility | Who sees the task |
|---|---|
| Private | the person who created it |
| Parents | the parent accounts (and the creator) |
| Family | all family members |

The server checks this in one place (`board.py`), for the interface and for MCP. Only the creator
changes the visibility. The creator, and parents who can see the task, can delete it.

**Limits:** Home Assistant administrators can read `.storage/family_tasks` and backups, and could
read task titles (for mentions, also the comment) in push notification calls. Opening up a private task also reveals its history.
Push reminders carry the task title, and mention messages also the comment. Both leave your server: they reach the phone through external
push services (those of the Companion app, Apple and Google).

## Requirements

Home Assistant 2026.12 or newer. Back up Home Assistant before installing.

## Install

While the repository is not yet listed in the Home Assistant Marketplace (HACS):

1. In the Marketplace, add this repository as a custom repository of type «Integration» and download it.
   Or copy `custom_components/family_tasks` to `/config/custom_components/`.
2. Restart Home Assistant.
3. Under «Devices & services», add «Family tasks» and choose who is family and who is a parent.

To remove it, delete the integration, then the folder, and restart.

## AI access (MCP)

Off by default. Each person turns it on for their own account («AI access», top right) and needs
their own long-lived access token. **That token is valid for the whole Home Assistant account,
not only for tasks**, so give it only to tools you trust.

## Develop

```bash
python3.14 -m venv .venv && .venv/bin/pip install -r requirements_test.txt
```

```bash
.venv/bin/pytest
```

Tests use made-up data only.

German is the source language of the interface: wrap new texts in `tr("…")` and add the English
text in `frontend/i18n.js`; a test fails if one is missing.

Colors, sizes and components are in `design-system/`. After changing `design-system/tokens.json`,
run `python3 tools/build_tokens.py`. `frontend/tokens.css` is generated, `components.css` holds the
components, `panel.css` the layout. After a new version, also raise `ASSETS` in
`family-tasks-panel.js`, or the browser keeps the old styles.

## License

MIT, see [LICENSE](LICENSE). Third-party parts: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
