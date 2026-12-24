import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const model = require("../out/model.js");
const quiz = require("../out/quiz.js");
const { TourSession } = require("../out/session.js");
const vm = require("../out/viewModel.js");
const { renderApp, text } = require("../media/view.js");

const lines = ["a", "b", "  target();", "c", "d", "e"];

test("resolveAnchor: exact match keeps the range", () => {
  const r = model.resolveAnchor(lines, { file: "x", line: 3, endLine: 4, text: "target();" });
  assert.deepEqual(r, { start: 2, end: 3, moved: 0, found: true });
});

test("resolveAnchor: follows the line when code moved", () => {
  const shifted = ["new1", "new2", ...lines];
  const down = model.resolveAnchor(shifted, { file: "x", line: 3, endLine: 4, text: "target();" });
  assert.deepEqual(down, { start: 4, end: 5, moved: 2, found: true });
  const up = model.resolveAnchor(lines.slice(1), { file: "x", line: 3, text: "target();" });
  assert.deepEqual(up, { start: 1, end: 1, moved: -1, found: true });
});

test("resolveAnchor: reports not found and clamps", () => {
  const r = model.resolveAnchor(lines, { file: "x", line: 99, text: "gone();" });
  assert.equal(r.found, false);
  assert.equal(r.start, lines.length - 1);
});

test("resolveAnchor: no text trusts the recorded line", () => {
  assert.deepEqual(model.resolveAnchor(lines, { file: "x", line: 2 }), { start: 1, end: 1, moved: 0, found: true });
});

const tour = () => ({
  slug: "T-1",
  title: "Test",
  branch: "fix/t-1",
  stops: [
    { id: "s1", title: "One", files: [], what: "w1", why: "y1", anchor: { file: "a.cs", line: 1 } },
    { id: "s2", title: "Two", files: [], what: "w2", why: "", rejected: ["Other way"], anchor: { file: "b.cs", line: 5 } },
    { id: "s3", title: "Plumbing", files: [], what: "p", why: "", plumbing: true, anchor: { file: "c.cs", line: 1 } },
  ],
  questions: [
    { id: "q1", stop: "s1", type: "predict", stem: "S1?", options: [{ label: "A", description: "a" }, { label: "B", description: "b" }, { label: "C", description: "c" }, { label: "D", description: "d" }], answer: 1, explanation: "e1", source: "a.cs:1" },
    { id: "q2", stop: "s2", type: "why", stem: "S2?", options: [{ label: "A", description: "a" }, { label: "B", description: "b" }, { label: "C", description: "c" }, { label: "D", description: "d" }], answer: 0, explanation: "e2", source: "b.cs:5" },
  ],
});

test("validateTour flags broken tours", () => {
  assert.deepEqual(model.validateTour(tour()), []);
  const bad = tour();
  bad.questions[0].answer = 7;
  bad.questions[1].stop = "nope";
  delete bad.stops[0].anchor;
  const problems = model.validateTour(bad);
  assert.equal(problems.length, 3, problems.join(" | "));
});

test("QuizState: first answer counts; score and missed", () => {
  const s = new quiz.QuizState(tour());
  assert.equal(s.answer(0, 2), false);
  assert.equal(s.answer(0, 1), false, "re-answering must not change the result");
  assert.equal(s.done, false);
  assert.equal(s.answer(1, 0), true);
  assert.equal(s.done, true);
  assert.equal(s.score, 1);
  assert.deepEqual(s.missed, ["q1"]);
  assert.deepEqual(s.toAttempt("full", "2026-12-23"), { date: "2026-12-23", mode: "full", score: 1, total: 2, missed: ["q1"] });
});

test("appendScore writes a header once, then one line per attempt", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ct-"));
  const file = path.join(dir, "scores.md");
  const t = tour();
  quiz.appendScore(file, t, { date: "2026-12-23", mode: "full", score: 1, total: 2, missed: ["q1"] });
  quiz.appendScore(file, t, { date: "2026-12-24", mode: "quiz", score: 2, total: 2, missed: [] });
  const text = fs.readFileSync(file, "utf8").trim().split("\n");
  assert.equal(text.length, 4);
  assert.equal(text[2], "| 2026-12-23 | T-1 | fix/t-1 | 1/2 | Q1 predict |");
  assert.equal(text[3], "| 2026-12-24 | T-1 | fix/t-1 | 2/2 | — |");
});

// ---------------------------------------------------------------- session

test("session: walk → quiz → done, finish reported once", () => {
  const s = new TourSession(tour(), "full");
  assert.equal(s.phase, "walk");
  s.next();
  s.next();
  assert.equal(s.stop, 2);
  s.next();
  assert.equal(s.phase, "quiz");
  assert.equal(s.q, 0);
  assert.equal(s.next(), undefined, "can't advance an unanswered question");
  assert.equal(s.q, 0);
  s.answer(0, 1);
  s.next();
  s.answer(1, 2);
  assert.equal(s.next(), "finish");
  assert.equal(s.phase, "done");
  s.logged = "Saved.";
  s.revisit(1);
  assert.deepEqual([s.phase, s.stop, s.returnToQuestion], ["walk", 1, 1]);
  s.next(); // "Back to question 2"
  assert.deepEqual([s.phase, s.q], ["quiz", 1]);
  assert.equal(s.next(), undefined, "already logged: no second finish");
  assert.equal(s.phase, "done");
});

test("session: skip to quiz, goto, prev from first question, quiz-only mode", () => {
  const s = new TourSession(tour(), "full");
  s.toQuiz();
  assert.deepEqual([s.phase, s.q], ["quiz", 0]);
  s.prev();
  assert.deepEqual([s.phase, s.stop], ["walk", 2], "back from Q1 returns to the last stop");
  s.goto(1);
  assert.ok(s.visited.has(1) && s.visited.has(2));
  s.toggleWhy();
  assert.equal(s.showWhy, true);
  s.goto(0);
  assert.equal(s.showWhy, false);
  const q = new TourSession(tour(), "quiz");
  assert.equal(q.phase, "quiz");
  q.prev();
  assert.equal(q.phase, "quiz", "quiz-only mode never walks back into stops");
});

test("session: answering only counts on the current question", () => {
  const s = new TourSession(tour(), "quiz");
  assert.equal(s.answer(1, 0), false);
  assert.equal(s.quiz.isAnswered(1), false);
  assert.equal(s.answer(0, 1), true);
});

test("session: no quiz means the last Next ends the tour", () => {
  const t = tour();
  t.questions = [];
  const s = new TourSession(t, "full");
  s.goto(2);
  assert.equal(s.next(), "end");
});

// ---------------------------------------------------------------- view model

test("view model hides answer keys until answered", () => {
  const s = new TourSession(tour(), "quiz");
  let v = vm.buildView(s);
  assert.equal(v.questions[0].answer, null);
  assert.equal(v.questions[0].explanation, undefined);
  assert.equal(JSON.stringify(v).includes("e1"), false, "explanation must not leak");
  s.answer(0, 3);
  v = vm.buildView(s);
  assert.deepEqual([v.questions[0].answer, v.questions[0].correct, v.questions[0].explanation], [1, false, "e1"]);
  assert.deepEqual(v.missed, [0]);
});

test("view model colours come from the stop's kind, never its position", () => {
  const t = tour();
  t.stops[0].kind = "bug";
  t.stops[1].kind = "added";
  let v = vm.buildView(new TourSession(t, "full"));
  assert.deepEqual(v.stops.map((s) => [s.kind, s.color, s.kindLabel]), [
    ["bug", vm.KINDS.bug.color, "Bug"],
    ["added", vm.KINDS.added.color, "New code"],
    ["plumbing", vm.KINDS.plumbing.color, "Plumbing"],
  ]);
  t.stops[0].kind = "nonsense";
  delete t.stops[1].kind;
  v = vm.buildView(new TourSession(t, "full"));
  assert.deepEqual([v.stops[0].kind, v.stops[1].kind], ["changed", "changed"], "unknown or missing kind falls back to changed");
  const colors = Object.values(vm.KINDS).map((k) => k.color);
  assert.equal(new Set(colors).size, colors.length, "every kind has its own colour");
  assert.ok(!colors.includes("#ffb400"), "amber is reserved for watch-out callouts");
});

// ---------------------------------------------------------------- panel renderer

test("renderer escapes tour text and keeps code spans", () => {
  assert.equal(text("a <b> `x<y>` & 'q'"), "a &lt;b&gt; <code>x&lt;y&gt;</code> &amp; &#39;q&#39;");
  const t = tour();
  t.stops[0].title = '<img src=x onerror="alert(1)">';
  const html = renderApp(vm.buildView(new TourSession(t, "full")));
  assert.ok(!html.includes("<img"), "raw HTML from a tour must never render");
});

test("renderer: stop view navigation and metro line", () => {
  const s = new TourSession(tour(), "full");
  let html = renderApp(vm.buildView(s), { animate: true });
  assert.ok(html.includes('class="card enter"'));
  assert.ok(!html.includes('data-cmd="prev"'), "no Back on the first stop");
  assert.ok(html.includes("Next ›") && html.includes("Skip to quiz") && html.includes("Why not another way?"));
  assert.equal((html.match(/class="seg /g) ?? []).length, 4, "3 stop segments + quiz segment");
  assert.ok(html.includes("seg now grow") && html.includes('<span class="count">1/3</span>'));
  s.goto(2);
  html = renderApp(vm.buildView(s));
  assert.ok(html.includes("Start the quiz ›") && !html.includes("Skip to quiz") && html.includes(">Plumbing</span>"));
  s.goto(1);
  s.toggleWhy();
  html = renderApp(vm.buildView(s));
  assert.ok(html.includes("Other way") && !html.includes("Why not another way?"));
  s.revisit(1);
  html = renderApp(vm.buildView(s));
  assert.ok(html.includes("Back to question 2") && !html.includes("Next ›"));
});

test("renderer: quiz options before and after answering", () => {
  const s = new TourSession(tour(), "quiz");
  let html = renderApp(vm.buildView(s));
  assert.equal((html.match(/data-cmd="answer"/g) ?? []).length, 4);
  assert.equal((html.match(/ disabled/g) ?? []).length, 0);
  s.answer(0, 3);
  html = renderApp(vm.buildView(s), { flash: true });
  assert.equal((html.match(/ disabled/g) ?? []).length, 4);
  assert.ok(html.includes("opt right") && html.includes("opt wrong shake"));
  assert.ok(html.includes("Not quite. It's B.") && html.includes("Revisit stop 1") && html.includes("Show me in the code"));
});

test("renderer: stories bar switches to questions in the quiz", () => {
  const s = new TourSession(tour(), "quiz");
  s.answer(0, 1);
  s.next();
  const html = renderApp(vm.buildView(s));
  assert.ok(html.includes("seg ok") && html.includes("seg now"), "Q1 right, Q2 current");
  assert.ok(html.includes('class="seg done tour"'), "a tour segment leads back to the stops");
  assert.ok(html.includes('<span class="count">Q 2/2</span>'));
});

test("renderer: theme toggle cycles auto → light → dark → auto", () => {
  const s = new TourSession(tour(), "full");
  const next = (theme) => /data-cmd="theme" data-args="\[&quot;(\w+)&quot;\]"/.exec(renderApp(vm.buildView(s, { theme })))[1];
  assert.deepEqual([next("auto"), next("light"), next("dark")], ["light", "dark", "auto"]);
  assert.equal(vm.asTheme("nonsense"), "auto");
});

test("renderer: score view", () => {
  const s = new TourSession(tour(), "quiz");
  s.answer(0, 0);
  s.next();
  s.answer(1, 0);
  s.next();
  s.logged = "Saved to scores.md.";
  const html = renderApp(vm.buildView(s));
  assert.ok(html.includes("<b>1/2</b>") && html.includes("50%") && html.includes("Missed") && html.includes("Saved to scores.md."));
  assert.ok(html.includes('data-cmd="retake"') && html.includes('data-cmd="end"'));
});

const real = process.env.CHANGE_TOUR_SAMPLE;
test("real tour loads and every anchor resolves", { skip: !real && "set CHANGE_TOUR_SAMPLE=<root>:<slug>" }, () => {
  const [root, slug] = real.split(":");
  const t = model.loadTour(model.tourPath(path.join(root, ".specs/tours"), slug));
  for (const s of t.stops) {
    const file = path.join(root, s.anchor.file);
    const r = model.resolveAnchor(fs.readFileSync(file, "utf8").split(/\r?\n/), s.anchor);
    assert.ok(r.found, `${s.id} anchor text not found in ${s.anchor.file}`);
  }
  for (const q of t.questions) assert.ok(fs.existsSync(path.join(root, model.parseSource(q.source).file)), q.source);
});
