# Change Tour

When Claude finishes a coding task, it hands you a short guided tour of what it changed instead of a long summary nobody reads. The tour opens the real files, points at each change, explains what changed and why, then checks your understanding with a few multiple-choice questions.

It has two parts:

| Part | Where | What it does |
| --- | --- | --- |
| **`/tour` Claude Code skill** | `claude-skill/tour/` | Writes the tour as data (`tour.json`): 5–8 stops in the order the code runs, plus 4–6 questions. An independent agent answers every question from the code alone before the tour ships, so answer keys are checked. |
| **VS Code extension** | `src/`, `media/` | Reads `tour.json` and shows it. A tour panel sits beside the editor, and the real lines are colour-marked in the editor. The quiz scores you and logs the result. |

## What you see

- **Editor:** each stop opens its file and marks the changed lines with a coloured bar, a gutter dot and a tag such as `New code · Stop 2/6 · …`.
- **Panel:**
  - **Progress:** a stories-style progress bar.
  - **Stop:** what changed, why, a "Watch out" note, any deleted code, and "Why not another way?".
  - **Navigation:** Back / Next / Skip to quiz. The file chip jumps to the lines.
  - **Ask Claude about this stop:** copies a ready prompt for Claude and saves your question into the tour.
- **Quiz:** answer cards A–D with instant ✓/✗, an explanation, "Show me in the code" and "Revisit stop". A score screen follows.
- **Keys:** ← and → move, A–D answer, W toggles "Why not another way?".
- **Theme:** the toggle cycles Auto (follows VS Code), Light and Dark, and is remembered.

Colours mean the kind of change, never the position:

| Colour | Kind | Meaning |
| --- | --- | --- |
| Red | `bug` | where the problem was, or what the change removed |
| Green | `added` | code this change adds |
| Blue | `changed` | existing code that behaves differently now |
| Violet | `tests` | how the change is checked or observed |
| Grey | `plumbing` | wiring only, no behaviour change |
| Amber | — | only for "Watch out" and "why: inferred" |

## Setup

```bash
# Extension
npm install
npm run install-ext        # build, package, install change-tour.vsix; then run "Developer: Reload Window"

# Skill: make Claude Code load it from this repo
ln -s "$PWD/claude-skill/tour" ~/.claude/skills/tour
```

## Use

- **Claude Code:** type `/tour` for the current branch, `/tour SE-317` for a ticket, or `/tour SE-317 --quiz` for the quiz only. At the end of a task Claude writes the tour and opens it for you.
- **VS Code:** use Explorer › **Change Tours**, or **Change Tour: Start Tour…** in the Command Palette.
- **From anywhere:** `open "vscode://nmhung.change-tour/start?slug=SE-317"` (add `&mode=quiz` for the quiz only).

## Where data lives

All tour data lives in the workspace you tour, never in this repo:

```
<workspace>/.specs/tours/<slug>/tour.json   # stops, questions, your attempts and asked questions
<workspace>/.specs/tours/scores.md          # one line per finished quiz
```

The folder is set by `changeTour.toursDir` (default `.specs/tours`). The format is in `claude-skill/tour/references/schema.md`, and the question-writing rules are in `references/questions.md`.

## Develop

```bash
npm test                                                # compile + node --test (pure modules and the panel renderer)
CHANGE_TOUR_SAMPLE=<repoRoot>:<slug> npm test           # also loads a real tour and checks every anchor still resolves
node scripts/preview.mjs <repoRoot> <slug> <outDir>     # static HTML previews of walk / quiz / score, light and dark
node scripts/to-codetour.mjs <repoRoot> <slug>          # export to Microsoft CodeTour (.tours/<slug>.tour)
```

| File | Role |
| --- | --- |
| `src/model.ts` | tour.json types, loading and validation, anchor drift resolution |
| `src/session.ts` | navigation state machine (walk → quiz → score) |
| `src/quiz.ts` | grading and the score log |
| `src/viewModel.ts` | the state sent to the panel; answer keys only once answered; kind → colour |
| `src/extension.ts` | VS Code glue: panel, editor decorations, status bar, tree view, `vscode://` handler |
| `media/view.js`, `media/tour.css` | panel renderer and styles |

The Figtree font is bundled under the SIL Open Font License (`media/Figtree-OFL.txt`).
