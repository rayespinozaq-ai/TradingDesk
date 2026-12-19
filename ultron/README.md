# Project Ultron

One objective in, an AI team out. Ultron is a Claude Code master orchestrator with 12 specialist agents, a persistent memory, a self-improvement loop, and a safety layer that keeps you in control.

```
                         ┌──────────────────────────┐
                         │   /ultron  (orchestrator) │
                         │ plans · delegates · learns│
                         └────────────┬─────────────┘
   Engineering         Execution            Growth             Self-improvement
   01 architect        04 trader            07 marketer        10 critic
   02 builder          05 creator           08 sales           11 evolver
   03 researcher       06 operator          09 memory-keeper   12 guardian
```

## Use it

Open Claude Code in this repo, then:

| Command | What it does |
|---|---|
| `/ultron <objective>` | Plans the objective, checks it with Guardian, runs the agents (in parallel where possible), has Critic review the work, records memory, and reports. |
| `/ultron-status` | Open items, approvals waiting, recent runs and scores, latest lessons, version. |
| `/ultron-evolve [focus]` | Audits past runs and proposes upgrades with tests. Nothing changes until you approve. |

You can also call one agent directly: "use the trader agent to check the market regime".

Example objectives:
- `/ultron run the daily brief workflow in ultron/workflows/daily-brief.md`
- `/ultron find 10 commercial leads in my service area and draft outreach`
- `/ultron add a sector-rotation panel to the TradingDesk app, with tests`
- `/ultron plan and draft next week's content using ultron/workflows/content-week.md`

## First-time setup

1. **Fill in `ultron/memory/profile.md`.** Every agent reads it: your businesses, goals, tools, voice and standing rules. Ultron is only as good as this file.
2. Read `ultron/guardian/policy.md` and adjust the limits to taste. Only you edit it.
3. Run `/ultron-status` to check everything loads.

## The flow

**Goal → Plan → Execute → Review → Improve**

1. **Goal.** Ultron reads the policy, your profile, and relevant memory.
2. **Plan.** `architect` writes the plan; `guardian` classifies every step by risk tier. You see the plan, and Ultron waits for your go-ahead when a step needs approval.
3. **Execute.** Specialists run, independent steps in parallel.
4. **Review.** `critic` scores each deliverable and sends it back for up to 2 fixes.
5. **Improve.** `memory-keeper` logs the run and lessons; `/ultron-evolve` turns them into upgrades.

## You stay in control

| Tier | Examples | Rule |
|---|---|---|
| 0 Think | research, analysis, reading your apps | free |
| 1 Draft | code on the branch, drafts, memory | free, labelled DRAFT |
| 2 Act | send email, post, book, write to QuickBooks, publish | **asks you every time** |
| 3 Never | place trades, move money, delete data, impersonate | **blocked** |

The Trader agent is an analyst: it builds plans with entry, stop, target, size and max loss from live data, and never places orders. `.claude/settings.json` also makes Claude Code prompt before the send, post, calendar and QuickBooks write tools, and blocks force-pushes and hard resets.

## What it is not

Claude Code agents run when you (or a schedule) start them. Ultron doesn't run 24/7 by itself. For recurring runs (a daily brief at 7am, a weekly evolve), set up a scheduled task that runs `/ultron …`. No system makes trading profits or follower growth automatic; Ultron makes you faster and more consistent, and shows you the real numbers.

## Files

```
.claude/agents/            the 12 agents (one markdown file each)
.claude/commands/          /ultron, /ultron-evolve, /ultron-status
.claude/settings.json      permission prompts and blocks
ultron/guardian/policy.md  the rules
ultron/memory/             profile, learnings, decisions, open items, run logs
ultron/workflows/          reusable multi-agent workflows
ultron/evolution/          upgrade proposals from evolver
ultron/CHANGELOG.md        version history
```

## Use Ultron elsewhere

- **Any Claude Code project:** install the plugin in `plugins/ultron/` (`/plugin marketplace add rayespinozaq-ai/TradingDesk`, then `/plugin install ultron@ultron-marketplace`), and run `/ultron-init` in the project.
- **A Claude.ai Project:** follow `ultron/claude-ai-project/README.md`.

The plugin's agents are copies of `.claude/agents/`. When an agent changes, copy it to `plugins/ultron/agents/` and bump the plugin version.
