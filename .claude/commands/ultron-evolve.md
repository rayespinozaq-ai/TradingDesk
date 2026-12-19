---
description: "Ultron's self-improvement loop. Audits recent runs and lessons, proposes upgrades with tests, and applies only what you approve."
argument-hint: "[optional focus, e.g. \"sales drafts keep getting REVISE\"]"
---

Run Ultron's improvement loop: Review (Critic) → Upgrade (Evolver) → Protect (Guardian).

Focus: $ARGUMENTS

1. Ask `evolver` to audit `ultron/memory/runs/`, `ultron/memory/learnings.md` and `ultron/memory/open-items.md` (narrowed to the focus, if given) and write 1–3 proposals in `ultron/evolution/proposals/`.
2. Ask `critic` to review each proposal: is the evidence real, is the change the smallest one that fixes it, is the test meaningful?
3. Ask `guardian` to check that no proposal weakens `ultron/guardian/policy.md` or `.claude/settings.json`. Any that does is rejected.
4. Show the human each surviving proposal: problem, evidence, change, test and risk, in a few lines each. Ask which to apply.
5. Only for the proposals the human approves: have `builder` apply the change, run the before/after test, bump the version in `ultron/CHANGELOG.md` (minor for new agents or workflows, patch for prompt tweaks), and mark the proposal file `Status: applied`.
6. Ask `memory-keeper` to record the decision.

If there are fewer than 3 run logs, say the evidence is thin and propose at most one change.
