# Family Tasks for Home Assistant (`family_tasks`)

One shared task board for your household inside Home Assistant, with visibility per issue.
The integration stores everything on your own Home Assistant server.

**Languages:** German and English. The interface follows the language of each person's Home Assistant
profile (German for German, English otherwise). Push messages and the sidebar title follow the system
language. Some error messages returned to AI tools are German.

## Features

- Two issue types: task and idea
- Built-in views: board (to do, in progress, waiting, done; drag with mouse or finger), «for you» (preset to your own issues, grouped by due date), schedule, list, archive (preset filter: completed more than 14 days ago)
- Your own views (board or list), each with its saved default filter and grouping. Built-in views can be renamed; all but board and list can be removed, and added back with «+». Tabs can be moved left and right. Views and filters are per person
- Status and resolution are separate, as in Jira: completed issues are «done», «won't do» or «duplicate»
- Filter by assignee, type, status, resolution, label, visibility and date; group by assignee, type, status or date
- Every issue has a fixed number (`I-12`) and its own address (`/family-tasks/I-12`); old `AUF-12` links still work
- «Copy link» uses the address that also works on the go: your external URL if you set one, otherwise your own Home Assistant Cloud (Nabu Casa) address, otherwise the one you have open
- Links between issues («blocks», «relates to»), shown only to people who can see both
- Description (Markdown), checklist, channels (where you talk to whom), labels, assignees, due date, follow-up date, priority, comments and history
- Recurring issues, push reminders through the Companion app
- `@name` in a comment notifies that person with a push message that opens the issue; people who cannot see the issue are not offered and get nothing
- Search by title and number
- MCP endpoint `/api/family_tasks/mcp` for accounts without admin rights
- Follows the [Atlassian Design System](https://atlassian.design/design-system), light and dark with your Home Assistant theme

## Who sees what

| Visibility | Who sees the issue |
|---|---|
| Private | the person who created it |
| A team | the members of that team (and the creator) |
| Everyone | all members |

**Members** are the accounts that can open «Tasks». **Teams** are named groups of members, for example
parents. Home Assistant administrators manage both under «Settings» (the gear button), also without being
a member themselves. You can pick the teams you are in; the form suggests your last choice.

The server checks this in one place (`board.py`), for the interface and for MCP. Only the creator
changes the visibility or deletes an issue. Importing is limited to administrators who are members.

- Deleting a team makes its issues private.
- When a person stops being a member, an administrator chooses who takes over their shared issues. Their private issues stay stored, but nobody sees them.

**Limits:** Home Assistant administrators can read `.storage/family_tasks` and backups, and could
read task titles (for mentions, also the comment) in push notification calls. Opening up a private issue also reveals its history.
Push reminders carry the issue title, and mention messages also the comment. Both leave your server: they reach the phone through external
push services (those of the Companion app, Apple and Google).

## Requirements

Home Assistant 2026.12 or newer. Back up Home Assistant before installing.

## Install

While the repository is not yet listed in the Home Assistant Marketplace (HACS):

1. In the Marketplace, add this repository as a custom repository of type «Integration» and download it.
   Or copy `custom_components/family_tasks` to `/config/custom_components/`.
2. Restart Home Assistant.
3. Under «Devices & services», add «Family tasks» and choose who takes part.

**Upgrading to 0.11:** completed issues get the resolution «done». The previous data is kept once in
`.storage/family_tasks.backup_pre_resolution`.

**Upgrading to 0.10:** nobody sees more or less than before. «Family» becomes «Everyone», the parent
accounts become the team «Parents» (German systems: «Eltern»). Parents can no longer delete issues of
others. The previous data is kept once in `.storage/family_tasks.backup_pre_teams`. Older versions do not
know teams, so restore a backup if you go back.

**Upgrading to 0.9:** tasks with the label `idea` or `idee` become issues of type idea and lose that label.
The previous data is kept once in `.storage/family_tasks.backup_pre_types`. Older versions do not know
types and views, so restore a backup if you go back.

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
node --test tests/js/*.test.js
```

Tests use made-up data only.

German is the source language of the interface: wrap new texts in `tr("…")` and add the English
text in `frontend/i18n.js`; a test fails if one is missing.

Colors, sizes and components are in `design-system/`. After changing `design-system/tokens.json`,
run `python3 tools/build_tokens.py`. `frontend/tokens.css` is generated, `components.css` holds the
components, `panel.css` the layout. With a new version, raise `VERSION` in `const.py` and
`manifest.json`, `ASSETS` and every `?v=` import in `frontend/`; `node --test` checks that they match.

## License

MIT, see [LICENSE](LICENSE). Third-party parts: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
