# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker. See `docs/agents/issue-tracker.md` for the tracker itself.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

The two category roles reuse GitHub's built-in labels: `bug` and `enhancement`.

## Creating the labels

`ready-for-agent` and `wontfix` already exist on `blairlabs/lectern`. The rest still need creating:

```bash
gh label create needs-triage --description "Maintainer needs to evaluate this issue"
gh label create needs-info --description "Waiting on reporter for more information"
gh label create ready-for-human --description "Requires human implementation"
```

`/wayfinder` creates its own `wayfinder:map` and `wayfinder:<type>` labels on first use.

Edit the middle column to match whatever vocabulary you actually use.
