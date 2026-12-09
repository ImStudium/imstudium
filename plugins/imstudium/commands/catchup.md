---
description: Catch up on what happened in your courses — new files, announcements, forum, deadlines
argument-hint: "[since, e.g. 3d · 2w · 2026-11-01] (default 7d)"
allowed-tools: Bash(imstudium context:*), Bash(imstudium search:*), Bash(imstudium today:*), Bash(imstudium week:*), Bash(imstudium klausuren:*), Bash(imstudium changes:*), Bash(imstudium news:*), Bash(imstudium tasks:*), Bash(imstudium feed:*), Bash(imstudium files tree:*), Bash(imstudium files list:*), Bash(imstudium status:*), Bash(imstudium stundenplan:*), Bash(imstudium studium:*), Bash(imstudium sprechstunden:*), Bash(imstudium people:*), Bash(imstudium courseware:*), Bash(imstudium wiki:*), Bash(imstudium forum:*), Bash(imstudium holidays:*), Bash(imstudium inbox:*), Bash(imstudium view:*), Bash(imstudium catalog:*), Bash(imstudium courses list:*), Bash(imstudium doctor:*), Bash(imstudium routes:*), Bash(imstudium sync:*), Bash(imstudium extract:*), Bash(imstudium index:*), Bash(imstudium quellen:*), Bash(imstudium zitieren:*), Bash(imstudium literatur:*), Bash(imstudium stile:*), Bash(imstudium arbeit:*), Bash(imstudium formulas list:*), Bash(imstudium formulas check:*), Bash(imstudium visual:*), Bash(imstudium materials:*), Bash(imstudium --version:*), Bash(imstudium semester status:*), Bash(imstudium semester --json:*)
---

Catch me up on my courses. Since: "$ARGUMENTS" — if that's empty, use `7d`.

Run, with `--json`, using that value as `--since`:

1. `imstudium changes --since <since> --json` — files that arrived or changed
2. `imstudium news --since <since> --json` — announcements across current courses
3. `imstudium feed --since <since> --json` — the Stud.IP activity stream
4. `imstudium tasks --open --json` and `imstudium klausuren --json` — what's due

Group by course, most important first: anything about exams, deadlines, room or date changes, cancelled sessions. One line per item, with what I should do about it. Don't read or summarise private messages — only say how many unread there are if `imstudium context --live --json` reports them.
