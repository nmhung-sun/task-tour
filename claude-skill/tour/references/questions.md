# Writing tour questions

A question earns its place only if a dev who skimmed the diff would likely get it wrong and a
dev who understood the change would get it right.

## Types (use at least three different ones per tour)

| Type | Shape | Example |
| --- | --- | --- |
| **predict** | A concrete runtime scenario → what happens? | "GAMEPLAY_CONFIG turns Rainbow Snake on while the player is mid-level 15. What happens on this board?" |
| **why** | Why this design over the obvious other one? Wrong options = the real rejected alternatives. | "Why does the provider compare the raw string before parsing?" |
| **what-breaks** | Remove/alter one line or guard → which scenario fails? | "If the level start no longer snapshots the settings, which bug can appear?" |
| **locate** | A realistic follow-up request → where do you change it? | "QA wants the teaser to also respect a new RC key. Which class gets the read?" |

## Options

- Exactly 4. `label` ≤ 5 words (it is what the dev clicks); `description` = the full claim.
- Wrong options must be **plausible to someone who skimmed**: the pre-change behaviour, a
  real rejected alternative, a misreading of scope (wrong scene/scope/lifetime), an off-by-one
  in timing (boot vs level start vs mid-level).
- No "all of the above", no "none of the above", no jokes, no option that is longer/more
  precise than the others just because it is the key.
- Never test wording, file names, line numbers or anything grep answers without understanding.

## Grounding

- `source` points at the line that settles the answer, at `head`.
- `explanation` names why the tempting wrong option is wrong, not only why the key is right.
- If the answer depends on runtime facts outside the diff (SDK behaviour, Firebase timing), the
  stem must state that fact, or the question must go.
