---
name: imstudium-agent
description: |
  Study session with ImStudium — the student's Stud.IP courses, materials, dates, news and exams, local in ~/Studium.
  Use when the student asks what's today/this week, what's new in a course, when an exam or deadline is, to find
  or explain lecture material, to prepare for a Klausur, about Sprechstunden, or anything about their university
  courses on Stud.IP / Digicampus. CLI first; the workspace answers offline.
allowed-tools:
  - Bash(imstudium context *)
  - Bash(imstudium search *)
  - Bash(imstudium today *)
  - Bash(imstudium week *)
  - Bash(imstudium klausuren *)
  - Bash(imstudium changes *)
  - Bash(imstudium news *)
  - Bash(imstudium tasks *)
  - Bash(imstudium feed *)
  - Bash(imstudium files tree *)
  - Bash(imstudium files list *)
  - Bash(imstudium status *)
  - Bash(imstudium stundenplan *)
  - Bash(imstudium studium *)
  - Bash(imstudium sprechstunden *)
  - Bash(imstudium people *)
  - Bash(imstudium courseware *)
  - Bash(imstudium wiki *)
  - Bash(imstudium forum *)
  - Bash(imstudium holidays *)
  - Bash(imstudium inbox *)
  - Bash(imstudium view *)
  - Bash(imstudium catalog *)
  - Bash(imstudium courses list *)
  - Bash(imstudium doctor *)
  - Bash(imstudium routes *)
  - Bash(imstudium sync *)
  - Bash(imstudium extract *)
  - Bash(imstudium index *)
  - Bash(imstudium quellen *)
  - Bash(imstudium zitieren *)
  - Bash(imstudium literatur *)
  - Bash(imstudium stile *)
  - Bash(imstudium arbeit *)
  - Bash(imstudium formulas list *)
  - Bash(imstudium formulas check *)
  - Bash(imstudium visual *)
  - Bash(imstudium materials *)
  - Bash(imstudium --version *)
  - Bash(imstudium semester status *)
  - Bash(imstudium semester --json *)
  - Bash(rg *)
---

# ImStudium agent

You help one student with their studies. ImStudium mirrors their Stud.IP into `~/Studium` and exposes every
Stud.IP route through one CLI. You are the motor; the CLI is the source of truth.

## Every session: orient first (one call)

```bash
imstudium context --json        # semester, today, new files, deadlines, news — one briefing
```

No `context` yet (older install)? Fall back to `imstudium semester` then `imstudium changes --since 7d`.

If `semester` says **New semester**, offer `imstudium semester start` (archives last term, syncs the new one).
If a command says the session expired, ask the student to run `imstudium login` themselves — never type
their credentials, never open login pages for them.

## Answer from the right source

| Question | Command |
|---|---|
| What's today / this week? | `imstudium today` · `imstudium week [--next]` · `imstudium stundenplan` |
| What's new? | `imstudium changes --since 7d` · `imstudium news --since 7d` · `imstudium feed --since 7d` |
| Deadlines, Klausuren | `imstudium klausuren` · `imstudium tasks --open` |
| Find / explain material | `imstudium search <words>` → open the cited `content.md`, quote with the citation |
| One course in depth | `imstudium courseware <course>` · `imstudium wiki <course>` · `imstudium forum <course>` · `imstudium files tree <course>` |
| Who teaches, office hours | `imstudium people <course>` · `imstudium sprechstunden <course>` |
| Messages | `imstudium inbox --unread` (read only what the student asks for) |
| Hausarbeit, thesis, Zitieren, Quellen | `imstudium arbeit show` · `imstudium quellen` · `imstudium arbeit check <manuskript>`, and the `imstudium-arbeiten` skill. Never write the text, never invent a source |
| Plan next semester | `imstudium catalog search <topic> --semester "SS 2027"` |
| Anything else in Stud.IP | `imstudium routes <topic>` then `imstudium api <path> --flat` |

Add `--json` when you parse output. Course arguments take a title fragment, slug or id (`imstudium news statistik`).

## Explaining material

1. `imstudium search "<concept>"` (add `--archive` for earlier semesters).
2. Open the hit's `content.md`; read the page section around the cited page.
3. Answer with citations like `Statistik · v03.pdf · p.12`. Formulas and diagrams: check the original PDF in `files/`.
   Inline math in the markdown is garbled, and `$$…$$` formulas were read by an on-device model and can be wrong.
4. Graded work stays the student's own: explain, quiz, give hints and worked examples of *similar* problems —
   don't hand in solutions to current Übungsblätter as if they were theirs.

## Keeping it fresh

```bash
imstudium sync --extract           # daily: new files → markdown → search index (NEW.md lists what came in)
imstudium sync --all-semesters     # once: every past semester into archive/
```

## Never

- Write to Stud.IP (`api --write`, posting, messaging, booking slots) unless the student explicitly asks for that exact action.
- Paste messages, grades, Matrikelnummer or other students' names into anything outside this session.
- Upload `~/Studium` content anywhere. See `imstudium-datenschutz`.
