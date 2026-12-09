---
description: Today's study briefing — dates, what's due, what's new, and the next step
argument-hint: "[--live]"
allowed-tools: Bash(imstudium context:*), Bash(imstudium search:*), Bash(imstudium today:*), Bash(imstudium week:*), Bash(imstudium klausuren:*), Bash(imstudium changes:*), Bash(imstudium news:*), Bash(imstudium tasks:*), Bash(imstudium feed:*), Bash(imstudium files tree:*), Bash(imstudium files list:*), Bash(imstudium status:*), Bash(imstudium stundenplan:*), Bash(imstudium studium:*), Bash(imstudium sprechstunden:*), Bash(imstudium people:*), Bash(imstudium courseware:*), Bash(imstudium wiki:*), Bash(imstudium forum:*), Bash(imstudium holidays:*), Bash(imstudium inbox:*), Bash(imstudium view:*), Bash(imstudium catalog:*), Bash(imstudium courses list:*), Bash(imstudium doctor:*), Bash(imstudium routes:*), Bash(imstudium sync:*), Bash(imstudium extract:*), Bash(imstudium index:*), Bash(imstudium quellen:*), Bash(imstudium zitieren:*), Bash(imstudium literatur:*), Bash(imstudium stile:*), Bash(imstudium arbeit:*), Bash(imstudium formulas list:*), Bash(imstudium formulas check:*), Bash(imstudium visual:*), Bash(imstudium materials:*), Bash(imstudium --version:*), Bash(imstudium semester status:*), Bash(imstudium semester --json:*)
---

Give me my study briefing for today.

Briefing from ImStudium:

!`imstudium context --json $ARGUMENTS 2>&1 || true`

Follow the `imstudium-semester-refresh` workflow with this data:

- If the output is an error document: `AUTH_REQUIRED` / `SESSION_EXPIRED` → tell me to run `imstudium login` myself; `imstudium: command not found` → point me to the install line in the plugin README. Stop there.
- Otherwise answer in this shape, short: **Today** (dates, cancelled ones marked) · **Due ≤ 14 days** (Abgaben and Klausuren with days left; mark unconfirmed exam dates) · **New** (files and news worth opening) · **Next** (one concrete action).
- If `next` suggests `imstudium semester start` or a sync, offer it as a question — don't run it.
