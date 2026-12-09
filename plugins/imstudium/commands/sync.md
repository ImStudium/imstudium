---
description: Sync Stud.IP into your study workspace — new files, news, courseware, dates, search index
argument-hint: "[--dry-run] [--semester <name>]"
allowed-tools: Bash(imstudium context:*), Bash(imstudium search:*), Bash(imstudium today:*), Bash(imstudium week:*), Bash(imstudium klausuren:*), Bash(imstudium changes:*), Bash(imstudium news:*), Bash(imstudium tasks:*), Bash(imstudium feed:*), Bash(imstudium files tree:*), Bash(imstudium files list:*), Bash(imstudium status:*), Bash(imstudium stundenplan:*), Bash(imstudium studium:*), Bash(imstudium sprechstunden:*), Bash(imstudium people:*), Bash(imstudium courseware:*), Bash(imstudium wiki:*), Bash(imstudium forum:*), Bash(imstudium holidays:*), Bash(imstudium inbox:*), Bash(imstudium view:*), Bash(imstudium catalog:*), Bash(imstudium courses list:*), Bash(imstudium doctor:*), Bash(imstudium routes:*), Bash(imstudium sync:*), Bash(imstudium extract:*), Bash(imstudium index:*), Bash(imstudium quellen:*), Bash(imstudium zitieren:*), Bash(imstudium literatur:*), Bash(imstudium stile:*), Bash(imstudium arbeit:*), Bash(imstudium formulas list:*), Bash(imstudium formulas check:*), Bash(imstudium visual:*), Bash(imstudium materials:*), Bash(imstudium --version:*), Bash(imstudium semester status:*), Bash(imstudium semester --json:*)
---

I'm asking you to sync my Studium workspace now.

1. `imstudium semester --json` — if Stud.IP is on a newer semester than the workspace, tell me and ask whether to run `imstudium semester start` (archives the old term) instead of a plain sync. Stop until I answer.
2. Otherwise run `imstudium sync --extract $ARGUMENTS` (it can take a few minutes on the first run; run it in the background if your harness allows and report when done).
3. Then `imstudium changes --since 1d` and summarise what came in, per course. Report failures with the error `code` and its hint — e.g. `SESSION_EXPIRED` means I need to run `imstudium login`.
