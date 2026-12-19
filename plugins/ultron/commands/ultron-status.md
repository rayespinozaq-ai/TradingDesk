---
description: "Ultron status board. Shows open items, approvals waiting, recent runs and their scores, latest lessons, and the current version."
---

Build a short status board from `ultron/memory/` and `ultron/CHANGELOG.md`:

1. **Version:** the newest entry in `ultron/CHANGELOG.md`
2. **Open items:** from `open-items.md`, overdue ones first, with due dates
3. **Recent runs:** the last 5 files in `runs/`: date, objective, Critic score, result in one line
4. **Latest lessons:** the top 5 lines of `learnings.md`
5. **Pending proposals:** files in `ultron/evolution/proposals/` not marked `Status: applied` or `Status: rejected`
6. **Profile:** say if `profile.md` is still the blank template

Read-only. Don't run any agent or change any file.
