# Issue tracker: Linear

Issues and PRDs for this repo live in Linear on the **Blair Labs** team (`BLA`). Use the Linear MCP tools for all operations — do not use `gh` for issues.

## Conventions

- **Team**: always scope creates and lists to Blair Labs (`BLA` / team id `b5b0dd6f-51fa-451c-99d4-d69d1f1d7d05`).
- **Create an issue**: `save_issue` with `title`, `team: "Blair Labs"` (or `BLA`), plus `description` / `labels` / `assignee` as needed.
- **Read an issue**: `get_issue` with the identifier (e.g. `BLA-123`); use `includeRelations: true` when blockers matter.
- **List issues**: `list_issues` with `team: "Blair Labs"` and filters (`state`, `label`, `assignee`, `query`, etc.).
- **Comment**: `save_comment` with `issueId` and markdown `body`.
- **Apply / replace labels**: `save_issue` with `id` and the full `labels` array (Linear MCP replaces the label set).
- **Close / cancel**: `save_issue` with `id` and `state` (`Done`, `Canceled`, or another Blair Labs status).

Existing type labels on the team: `bug`, `improvement`, `feature`. Triage-role labels are separate — see `docs/agents/triage-labels.md`.

## When a skill says "publish to the issue tracker"

Create a Linear issue on Blair Labs.

## When a skill says "fetch the relevant ticket"

`get_issue` for that identifier (with comments via `list_comments` when needed).

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: one issue labelled `wayfinder:map`, holding Notes / Decisions-so-far / Fog.
- **Child ticket**: a Linear sub-issue (`parentId` pointing at the map). Labels: `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`). Once claimed, assign to the driving dev.
- **Blocking**: Linear relations via `blockedBy` / `blocks` on `save_issue`. A ticket is unblocked when every blocker is Done/Canceled.
- **Frontier query**: list open children of the map (`list_issues` with `parentId`), drop any with open blockers or an assignee; first in map order wins.
- **Claim**: `save_issue` with `assignee: "me"` — the session's first write.
- **Resolve**: comment the answer, set state to `Done`, then append a context pointer to the map's Decisions-so-far.
