---
description: Explain a concept from your own lecture material, with page citations
argument-hint: "<concept> [in <course>]"
allowed-tools: Bash(imstudium context:*), Bash(imstudium search:*), Bash(imstudium today:*), Bash(imstudium week:*), Bash(imstudium klausuren:*), Bash(imstudium changes:*), Bash(imstudium news:*), Bash(imstudium tasks:*), Bash(imstudium feed:*), Bash(imstudium files tree:*), Bash(imstudium files list:*), Bash(imstudium status:*), Bash(imstudium stundenplan:*), Bash(imstudium studium:*), Bash(imstudium sprechstunden:*), Bash(imstudium people:*), Bash(imstudium courseware:*), Bash(imstudium wiki:*), Bash(imstudium forum:*), Bash(imstudium holidays:*), Bash(imstudium inbox:*), Bash(imstudium view:*), Bash(imstudium catalog:*), Bash(imstudium courses list:*), Bash(imstudium doctor:*), Bash(imstudium routes:*), Bash(imstudium sync:*), Bash(imstudium extract:*), Bash(imstudium index:*), Bash(imstudium quellen:*), Bash(imstudium zitieren:*), Bash(imstudium literatur:*), Bash(imstudium stile:*), Bash(imstudium arbeit:*), Bash(imstudium formulas list:*), Bash(imstudium formulas check:*), Bash(imstudium visual:*), Bash(imstudium materials:*), Bash(imstudium --version:*), Bash(imstudium semester status:*), Bash(imstudium semester --json:*), Bash(rg:*), Read, Grep, Glob
---

Explain from my course material: $ARGUMENTS

1. `imstudium search "<the concept>" -n 10 --json` (add `--course` if I named one; `--archive` if nothing current matches).
2. Read the top hits' `content.md` around the cited pages. Formulas, plots and image-only pages: open the original PDF in `files/` — never reconstruct math from the markdown.
3. Explain in the lecture's own notation: definition → intuition → one worked example → one common mistake. Cite as `Course · file · p.N`. Mark anything that comes from general knowledge rather than my slides.
4. End with one check question for me — and wait for my answer.
