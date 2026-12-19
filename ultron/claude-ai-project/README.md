# Ultron in a Claude.ai Project

1. In claude.ai, create a Project named **Ultron**.
2. Paste `INSTRUCTIONS.md` into the project's **instructions**.
3. Upload these as **project knowledge**:
   - `ultron/memory/profile.md` (fill it in first)
   - `ultron/guardian/policy.md`
   - `ultron/claude-ai-project/ultron-team.md`
   - `ultron/workflows/*.md` (optional)
   - `ultron/memory/learnings.md` (optional, re-upload as it grows)
4. Start a chat: "Objective: …"

Limits compared with Claude Code: one Claude plays all roles (no parallel agents), the Guardian is instructions only (no permission prompts), and memory doesn't save itself. Paste each chat's "Memory update" block into `learnings.md` / `open-items.md` and re-upload.
