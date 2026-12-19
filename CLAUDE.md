# TradingDesk + Ultron

This repo holds two things:

1. **TradingDesk**: a browser trading-analysis app (see `README.md`). Plain JS, no build step. Run tests with `npm test`. It never places orders.
2. **Ultron**: a multi-agent system for running the business from Claude Code (see `ultron/README.md`). Entry point: `/ultron <objective>`.

## Rules for every session
- `ultron/guardian/policy.md` decides what may be done without asking. Sending, posting, booking, spending, and writing to outside systems need the human's explicit yes each time. Placing trades, moving money and deleting data are never done.
- Read `ultron/memory/profile.md` before business work.
- Never invent numbers, results or claims. Market data must be live and dated.
