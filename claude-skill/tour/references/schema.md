# tour.json schema

```jsonc
{
  "slug": "SE-317",
  "title": "Rainbow Snake follows remote config without a restart",
  "branch": "fix/SE-317-rainbow-snake-live-config",
  "prs": [537],
  "base": "<sha>",            // merge-base used for the diff
  "head": "<sha>",            // HEAD when generated; tour is stale when HEAD moves
  "generated": "2026-12-23",
  "why_source": "session",    // "session" | "inferred"
  "minutes": 6,               // estimated: ~45 s per stop + ~40 s per question

  "stops": [
    {
      "id": "s1",
      "kind": "added",        // REQUIRED, drives the stop's colour everywhere (see below)
      "title": "Settings read live, parsed once per change",
      "files": ["Assets/Game/Scripts/.../SpecialSnakeSettingsProvider.cs"],
      "what": "≤ 2 sentences: what the code now does.",
      "why": "≤ 3 sentences: why it is done this way.",
      "rejected": ["Alternative — why not (only if evidenced)"],
      "risk": "optional: what breaks / what to watch",
      "anchor": {             // REQUIRED: where the editor bubble opens (real file at head)
        "file": "Assets/Game/Scripts/.../SpecialSnakeSettingsProvider.cs",
        "line": 34,           // 1-based start of the highlighted range
        "endLine": 62,        // inclusive; ≤ 25 lines after line
        "text": "public SpecialSnakeSettings Current"   // trimmed content of `line`, follows drift
      },
      "removed": "optional: deleted lines, shown as a code block in the bubble",
      "hunk": "chat fallback only: // SpecialSnakeSettingsProvider.cs:20 …≤ 25 lines…",
      "plumbing": false       // true only for the final plumbing stop (never quizzed)
    }
  ],

  "questions": [
    {
      "id": "q1",
      "stop": "s1",
      "type": "predict",      // predict | why | what-breaks | locate
      "stem": "≤ 300 chars",
      "snippet": "optional code shown in every option's preview",
      "options": [            // exactly 4; label ≤ 5 words, description = the full claim
        { "label": "…", "description": "…", "preview": "optional per-option code" }
      ],
      "answer": 2,            // 0-based index into options
      "explanation": "1–2 sentences; why the key is right and the tempting wrong option is wrong",
      "source": "Assets/Game/Scripts/.../File.cs:42"
    }
  ],

  "verification": {
    "checked": "2026-12-23",
    "agreed": ["q1", "q2", "q4", "q5"],
    "fixed": [{ "id": "q3", "issue": "options B and C both defensible", "action": "rewrote stem" }],
    "dropped": []
  },

  "attempts": [               // appended by the extension (or chat fallback)
    { "date": "2026-12-23", "mode": "full", "score": 4, "total": 5, "missed": ["q3"] }
  ],

  "asked": [                  // appended by the extension when the dev replies in a bubble
    { "date": "2026-12-23", "stop": "s2", "text": "why not keep last-good?", "answer": "written by Claude" }
  ]
}
```

## Stop `kind` → colour (fixed meaning, never by position)

| kind | colour | use for |
| --- | --- | --- |
| `bug` | red | where the problem was, or code the change removed (root cause stop) |
| `added` | green | new classes/methods/behaviour this change adds |
| `changed` | blue | existing code that now behaves differently |
| `tests` | violet | tests, debug overlays, logging: how the change is checked or observed |
| `plumbing` | grey | DI wiring, `.meta`, renames, constructor plumbing (the final stop) |

Amber is never a stop colour: it marks "watch out" (`risk`) and "why: inferred".

Answer positions across a tour must vary (not all the same index; no more than two in a row
equal).
