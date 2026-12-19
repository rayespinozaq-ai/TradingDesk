# Ultron plugin

A master orchestrator plus 12 specialist agents for Claude Code: plan, delegate, review, remember and improve, with a safety policy that keeps a human in control.

## Install

From a Claude Code session:

```
/plugin marketplace add rayespinozaq-ai/TradingDesk
/plugin install ultron@ultron-marketplace
```

## Use

```
/ultron-init                 # once per project: creates ultron/ (policy, memory, workflows)
/ultron <objective>          # plan → execute → review → improve
/ultron-status               # open items, recent runs, lessons
/ultron-evolve [focus]       # proposes upgrades; you approve
```

Fill in `ultron/memory/profile.md` after `/ultron-init`. Every agent reads it.

Agents: architect, builder, researcher, trader, creator, operator, marketer, sales, memory-keeper, critic, evolver, guardian.

Safety: anything that sends, posts, books, spends or writes to an outside system asks first, every time. Trading is research only, and nothing places orders, moves money or deletes data. See `ultron/guardian/policy.md` after setup.
