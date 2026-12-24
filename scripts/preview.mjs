#!/usr/bin/env node
// Writes static previews of the tour panel (walk / quiz / score, light and dark) for a design check.
// Usage: node scripts/preview.mjs <workspaceRoot> <slug> <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { loadTour, tourPath } = require("../out/model.js");
const { TourSession } = require("../out/session.js");
const { buildView } = require("../out/viewModel.js");
const { renderApp } = require("../media/view.js");

const [root, slug, outDir] = process.argv.slice(2);
const tour = loadTour(tourPath(path.join(root, ".specs/tours"), slug));
fs.mkdirSync(outDir, { recursive: true });
const media = path.resolve(here, "../media");
for (const f of ["tour.css", "Figtree.woff2"]) fs.copyFileSync(path.join(media, f), path.join(outDir, f));

const shots = [];
const walk = new TourSession(tour, "full");
walk.goto(1);
walk.goto(2);
walk.goto(1);
walk.toggleWhy();
shots.push(["walk", buildView(walk, { driftNote: "This code moved down 3 lines since the tour was written." }), { animate: false }]);

const q = new TourSession(tour, "quiz");
q.answer(0, tour.questions[0].answer);
q.next();
q.answer(1, (tour.questions[1].answer + 1) % 4);
shots.push(["quiz", buildView(q), {}]);

const open = new TourSession(tour, "quiz");
open.answer(0, tour.questions[0].answer);
open.next();
shots.push(["quiz-open", buildView(open), {}]);

const done = new TourSession(tour, "quiz");
tour.questions.forEach((x, i) => {
  done.answer(i, i === 2 ? (x.answer + 1) % 4 : x.answer);
  done.next();
});
done.logged = "Saved to .specs/tours/scores.md.";
shots.push(["score", buildView(done), {}]);

for (const theme of ["light", "dark"]) {
  for (const [name, state, opts] of shots) {
    state.theme = theme;
    const html = `<!DOCTYPE html><html data-theme="${theme}"><head><meta charset="utf-8"><link rel="stylesheet" href="tour.css"><style>*{animation:none!important}</style></head><body class="vscode-${theme}"><main id="app">${renderApp(state, opts)}</main></body></html>`;
    fs.writeFileSync(path.join(outDir, `${name}-${theme}.html`), html);
  }
}
console.log(outDir);
