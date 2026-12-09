---
description: Diagnose ImStudium — install, sign-in, workspace, agent wiring — and say how to fix each problem
allowed-tools: Bash(imstudium context:*), Bash(imstudium search:*), Bash(imstudium today:*), Bash(imstudium week:*), Bash(imstudium klausuren:*), Bash(imstudium changes:*), Bash(imstudium news:*), Bash(imstudium tasks:*), Bash(imstudium feed:*), Bash(imstudium files tree:*), Bash(imstudium files list:*), Bash(imstudium status:*), Bash(imstudium stundenplan:*), Bash(imstudium studium:*), Bash(imstudium sprechstunden:*), Bash(imstudium people:*), Bash(imstudium courseware:*), Bash(imstudium wiki:*), Bash(imstudium forum:*), Bash(imstudium holidays:*), Bash(imstudium inbox:*), Bash(imstudium view:*), Bash(imstudium catalog:*), Bash(imstudium courses list:*), Bash(imstudium doctor:*), Bash(imstudium routes:*), Bash(imstudium sync:*), Bash(imstudium extract:*), Bash(imstudium index:*), Bash(imstudium quellen:*), Bash(imstudium zitieren:*), Bash(imstudium literatur:*), Bash(imstudium stile:*), Bash(imstudium arbeit:*), Bash(imstudium formulas list:*), Bash(imstudium formulas check:*), Bash(imstudium visual:*), Bash(imstudium materials:*), Bash(imstudium --version:*), Bash(imstudium semester status:*), Bash(imstudium semester --json:*), Bash(which:*)
---

!`imstudium doctor --json 2>&1 || true`

!`imstudium status --json 2>&1 || true`

Explain each `warn` or `fail` check in one line with its `fix`. Things only I can do (signing in with `imstudium login`, installing software, approving a setting) — tell me the exact command. Don't run `setup`, `sync` or `login` yourself. If everything passes, say so in one line.
