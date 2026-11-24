---
description: After a phase is done, write missing tests, then run the full test suite and the Postman API collection, and summarise.
---

Run the post-phase verification pipeline for SyncLab. $ARGUMENTS may name a phase (e.g. "phase 2"). Otherwise use the latest completed phase in `docs/PROGRESS.md`.

1. Launch the **test-writer** subagent first and wait for it. Pass it the phase to cover.
2. Then launch the **test-runner** and **api-tester** subagents **in parallel** (one message, two Agent calls). They are independent: one runs typecheck, lint and the Vitest/Playwright suites; the other runs the Postman collection against the Docker stack at http://localhost:8088. Tell api-tester to rebuild the stack first if the server code changed in this phase.
3. When both finish, give the user one combined report:
   - New tests added (from test-writer)
   - The test-runner status block
   - The API test summary and any failing requests
   - A verdict: **ready for the next phase** only if everything passed; otherwise list exactly what to fix, most important first.
4. Do not fix failures and do not commit unless the user asks. If test-writer added tests that pass, offer to commit them as `test: add coverage for <phase>`.
