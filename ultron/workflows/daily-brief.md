# Workflow: daily brief

Run with: `/ultron run the daily brief workflow in ultron/workflows/daily-brief.md`

| Step | Agent | Output | Tier |
|---|---|---|---|
| 1 | `trader` | Market regime + top 3 graded setups from the watchlist, live data with as-of date | 0 |
| 2 | `operator` | Yesterday's numbers from connected apps (jobs, revenue, open invoices), in the profile's report format | 0 |
| 3 | `sales` | Pipeline counts by stage + follow-ups due today, as drafts | 1 |
| 4 | `marketer` | Today's scheduled content and yesterday's results | 0 |
| 5 | `critic` | PASS/REVISE on the combined brief | 0 |
| 6 | `memory-keeper` | Run log + open items | 1 |

Steps 1–4 run in parallel. Output: one screen, numbers first, approvals needed at the bottom.
