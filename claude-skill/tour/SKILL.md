---
name: tour
description: Interactive walkthrough of the code changes of a task, followed by a multiple-choice quiz that checks the dev understood them, with the score logged. Use when the user types /tour, asks to be walked through / quizzed on / explained the changes of a branch, PR or ticket, and at the end of every code task in snake-escape-unity (generate the tour, then offer it).
---

# Change Tour

The dev who ran Claude will not read a long summary. This skill replaces it with one short guided
walk through the change, then 4–6 questions that prove they understood it. The tour is data
(`tour.json`), generated once and replayable in any session.

**The walkthrough and quiz run in the editor, not in chat.** The private VS Code extension
`nmhung.change-tour` (source `~/dev/change-tour/`) reads `tour.json`, opens each anchor in the real
file, highlights it and shows an explanation bubble with Back / Next / Why-not / Quiz links. The
quiz is answered in bubbles too, and it logs the score itself. This skill's job is to **generate**
the tour and **open** it:

```bash
open "vscode://nmhung.change-tour/start?slug=<slug>"            # full tour
open "vscode://nmhung.change-tour/start?slug=<slug>&mode=quiz"  # quiz only
```

The user rejected the chat-dialog walkthrough (2026-12-23). Use §2/§3 below only if the extension is
missing (`code --list-extensions | grep nmhung.change-tour` is empty) and the user agrees.
To rebuild or reinstall the extension, run `npm run install-ext` in `~/dev/change-tour`.

Storage (local only; `.specs/` is gitignored in this checkout):

```
.specs/tours/<slug>/tour.json   # schema: references/schema.md
.specs/tours/scores.md          # one line per quiz attempt
```

`<slug>` = ticket id when known (`SE-317`, `SBUG-45`), else the branch name with `/` → `-`.

## Modes

| Invocation | What happens |
| --- | --- |
| `/tour` | Tour for the current branch. Reuse `tour.json` if it exists and its `head` equals `git rev-parse HEAD`, else (re)generate. Then open it in the editor (URL above). |
| `/tour <ticket\|slug\|PR#>` | Same, for that task. A ticket may span several PRs/commits: collect all of them. |
| `/tour <x> --quiz` | Open quiz-only mode. |
| `/tour <x> --regen` | Force regeneration. |
| `/tour list` | Table of tours in `.specs/tours/` with last score from `scores.md`. |
| `/tour <x> --codetour` | Also export `.tours/<slug>.tour` for CodeTour: `node ~/dev/change-tour/scripts/to-codetour.mjs <repoRoot> <slug>`. |
| end of a code task (no invocation) | Generate the tour while the session's reasoning is still available, then open it with the URL above. Final chat report: 2–3 lines plus "tour opened in your editor". |

**Questions from the bubbles.** Replies typed into a bubble are saved to `tour.json.asked`
(`{date, stop, text}`) and copied to the clipboard as a prompt. When the user pastes one, or on any
`/tour <slug>` invocation where `asked` has entries without an `answer` field, answer each one from
the code, then write the answer back as `answer` on that entry.

## 1. Generate

1. **Find the change.**
   - Base: the PR's `baseRefName` (`gh pr list --head <branch> --json number,baseRefName`) if a PR
     exists, else whichever of `origin/staging-1.5.1` / `origin/staging` has the fewest commits
     in `git log <base>..HEAD`. Record `base` and `head` SHAs.
   - For a ticket: `git log --all --grep=<ticket>` plus `gh pr list --state all --search <ticket>`;
     the change is the union of those commits.
   - Read: `git diff --stat`, the full diff of code files, commit bodies, the PR body,
     `.specs/<slug>*/` if present.
2. **Recover the why.** If this session made the change, your own reasoning is the primary source
   (rejected alternatives, gotchas hit, what broke during verification): mark `why_source: "session"`.
   Otherwise read the code around the hunks, the commits, the spec and the PR and mark
   `why_source: "inferred"`. Never invent a rejected alternative that isn't evidenced.
3. **Cut stops** (5–8, schema in `references/schema.md`):
   - Order by **execution / data flow** (where the value enters → who consumes it → UI/debug →
     tests), not by file path.
   - One stop = one idea, ≤ 2 files, a **focus hunk of ≤ 25 lines** (trim with `…`; add
     `// ←` annotations on the 1–3 lines that matter).
   - `what` ≤ 2 sentences, `why` ≤ 3 sentences, optional `risk` (what would break / what to watch).
   - The last stop is always **Plumbing**: DI registrations, `.meta`, prefab/scene/asset YAML,
     lock files, renamed call sites — one line each, never quizzed. Exception: a serialized
     value that *is* the change (a config default, a prefab field) gets a real stop.
   - Tests get one stop: which behaviours are pinned and which are not.
   - **Every stop needs a `kind`:** `bug` | `added` | `changed` | `tests` | `plumbing`. It sets the
     stop's colour (red / green / blue / violet / grey) in the panel and the editor, so pick it by
     what the code *is*, never to vary colours. Table: `references/schema.md`.
   - **Every stop needs an `anchor`:** `{file, line, endLine, text}` on code that exists at
     `head`. `line` to `endLine` is the range that gets highlighted (≤ 25 lines). `text` is the trimmed
     content of `line`, which lets the extension follow the code when it moves. For deleted code,
     anchor on the surviving code that explains it, and put the deleted lines in `removed`.
     The bubble shows the real file, so the stop text must not repeat the code; `hunk` is only
     a fallback for chat mode.
4. **Write questions** (4–6) following `references/questions.md`. Each question references a stop
   and a `source` `file:line` that exists at `head`.
5. **Blind answer-key check** — mandatory before the tour is shown:
   - Dispatch one `Explore` agent (read-only, thoroughness medium). Give it: repo path, base/head,
     the changed file list, and every question **with options but without answers**. Ask it to
     answer each from the code, cite `file:line`, and flag any question where a second option is
     defensible or the stem is unclear.
   - Its answer ≠ key → re-read the code yourself. If the key was wrong, fix it; if the question
     is ambiguous, rewrite it (then re-check only that question) or drop it. Never ship below 4
     questions — write a replacement instead.
   - Record the outcome in `verification` (schema).
6. **Save** `tour.json`, validate with
   `jq -e '(.stops|length) as $s | $s>=3 and $s<=8 and (.questions|length)>=4 and all(.questions[]; (.options|length)==4)' tour.json`,
   and check every `source` path exists. Then run the extension's own check, which loads the tour
   with its parser and confirms every anchor's `text` is found:
   `cd ~/dev/change-tour && CHANGE_TOUR_SAMPLE=<repoRoot>:<slug> node --test test/core.test.mjs`
   (all tests must pass, none skipped).
7. **Open** it: `open "vscode://nmhung.change-tour/start?slug=<slug>"`.

## 2. Walk through (chat fallback only)

One `AskUserQuestion` call per stop. The dialog may hide everything written before it, so the
dialog itself must carry the content:

- `header`: `Stop k/N` (≤ 12 chars).
- `question`: `Stop k/N — <title>. <what> <why>` (plain text, no markdown headings, ≤ ~450 chars;
  append ` Risk: <risk>` when present).
- `options` (single-select):
  1. `Next` — preview = the focus hunk (`// path:line` header, annotated lines).
  2. `Why not another way?` — preview = the rejected alternatives (or "none recorded" for
     inferred tours). Choosing it: answer in one short paragraph, then re-ask the same stop
     without this option.
  3. `Skip to quiz`.
- Typed "Other" text = a free question about this stop. Answer it briefly from the code (read
  more if needed), then re-show the same stop.

Keep the walk moving: no text between stops except answers to the dev's own questions.

## 3. Quiz (chat fallback only; the extension grades and logs on its own)

- One `AskUserQuestion` per question. `header`: `Q k/N`. Options: the 4 stored options in stored
  order (positions are pre-varied at generation). Never mark an option "(Recommended)" or hint
  at the answer. Put code the stem needs into the `preview` of **every** option (same snippet), or
  a per-option snippet when the options themselves are code.
- Feedback for question k goes at the **start of question k+1's `question` text**:
  `✓ Q k: <one-line explanation>.` or
  `✗ Q k (answer: <label>): <explanation> — see <source>, stop <n>.` After the last question, print
  the feedback as normal text.
- Typed "Other" answers: grade by meaning; correct only if it clearly states the keyed answer.
- Never reveal answers of upcoming questions in feedback.

## 4. Score

1. Print a short result block:
   ```
   SE-317 tour — 4/5 (80%)
   Missed: Q3 What-breaks — the snapshot is taken at level start (GameplayController.cs:212)
   ```
   If everything was correct, one line. No other summary — the walkthrough already did that job.
2. Append to `tour.json.attempts`: `{date, mode: "full"|"quiz", score, total, missed: [qid]}`.
3. Append one line to `.specs/tours/scores.md` (create with a header row if missing):
   `| 2026-12-23 | SE-317 | fix/SE-317-… | 4/5 | Q3 what-breaks |`
4. Offer nothing else; done.

## Rules

- The tour describes **only what the diff does** — no praise, no "this improves maintainability".
- Naming: snakes, never arrows; player-facing Rainbow Snake, code `SpecialSnake`.
- Never quiz trivia: line counts, file names, commit order, log message wording.
- Total time target: ≤ 10 minutes. If the change is too large for 8 stops, split into
  `<slug>-1`, `<slug>-2` tours by subsystem and say so up front.
- Don't modify game code while touring. A bug spotted during the tour is reported after the
  score, not fixed silently.
