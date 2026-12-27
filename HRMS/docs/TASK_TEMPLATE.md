# Codex Task Prompt Template

Copy this prompt and fill the fields. Keep tasks small enough to inspect and verify independently.

---
**Task ID:** TXX  
**Goal:** [one observable outcome]  
**Requirement IDs:** [P1.xx]  
**Scope:** [exact behaviors included]  
**Out of scope:** [features not to touch]  
**Relevant docs:** AGENTS.md, docs/REQUIREMENTS.md sections [..], plus [specific docs]  
**Dependencies/contracts:** [existing route/schema/type/service to reuse]  
**Acceptance criteria:**
- [ ] ...
- [ ] ...
- [ ] ...

Instructions:
1. Inspect relevant code and existing patterns before editing.
2. If a required shared schema/API contract is unclear, report the issue and stop before changing it.
3. Implement only this task; avoid unrelated refactors and new dependencies.
4. Add/update focused tests or explain why a test cannot reasonably be added.
5. Run relevant test, lint, typecheck and/or build commands available in this repo.
6. Inspect the diff and check authorization, tenant scope, validation, and sensitive data handling where relevant.
7. Update docs/TASKS.md only if the task is verified complete.

Final report (concise):
- What changed
- Files changed
- Acceptance criteria status
- Commands run and actual results
- Known gaps/assumptions
- Suggested next task (do not start it)

Do not claim checks passed if they were not run.
---
