// Pure tour model: no `vscode` import, so node --test can cover it.
import * as fs from "node:fs";
import * as path from "node:path";

export interface Anchor {
  file: string;
  line: number; // 1-based, first line of the range
  endLine?: number; // 1-based, inclusive
  text?: string; // trimmed content of `line` at generation time, used to follow drift
}

/** What the stop's code is, relative to the change. Drives its colour everywhere. */
export type StopKind = "bug" | "added" | "changed" | "tests" | "plumbing";
export const STOP_KINDS: readonly StopKind[] = ["bug", "added", "changed", "tests", "plumbing"];

export interface Stop {
  id: string;
  kind?: StopKind;
  title: string;
  files: string[];
  what: string;
  why: string;
  rejected?: string[];
  risk?: string;
  hunk?: string;
  removed?: string;
  plumbing?: boolean;
  anchor?: Anchor;
}

export interface Option {
  label: string;
  description: string;
  preview?: string;
}

export interface Question {
  id: string;
  stop: string;
  type: "predict" | "why" | "what-breaks" | "locate";
  stem: string;
  snippet?: string;
  options: Option[];
  answer: number;
  explanation: string;
  source: string; // "path:line"
}

export interface Attempt {
  date: string;
  mode: "full" | "quiz";
  score: number;
  total: number;
  missed: string[];
}

export interface Asked {
  date: string;
  stop: string;
  text: string;
}

export interface Tour {
  slug: string;
  title: string;
  branch: string;
  prs?: number[];
  base?: string;
  head?: string;
  generated?: string;
  why_source?: "session" | "inferred";
  minutes?: number;
  stops: Stop[];
  questions: Question[];
  verification?: unknown;
  attempts?: Attempt[];
  asked?: Asked[];
}

export function tourPath(toursDir: string, slug: string): string {
  return path.join(toursDir, slug, "tour.json");
}

export function loadTour(file: string): Tour {
  const tour = JSON.parse(fs.readFileSync(file, "utf8")) as Tour;
  const problems = validateTour(tour);
  if (problems.length) throw new Error(`${file}: ${problems.join("; ")}`);
  return tour;
}

export function saveTour(file: string, tour: Tour): void {
  fs.writeFileSync(file, JSON.stringify(tour, null, 2) + "\n");
}

export function validateTour(tour: Tour): string[] {
  const out: string[] = [];
  if (!tour || typeof tour !== "object") return ["not an object"];
  if (!Array.isArray(tour.stops) || tour.stops.length === 0) out.push("no stops");
  if (!Array.isArray(tour.questions)) out.push("no questions array");
  const stopIds = new Set((tour.stops ?? []).map((s) => s.id));
  for (const s of tour.stops ?? []) {
    if (!s.anchor) out.push(`stop ${s.id} has no anchor`);
    if (s.kind !== undefined && !STOP_KINDS.includes(s.kind)) out.push(`stop ${s.id}: unknown kind "${s.kind}"`);
  }
  for (const q of tour.questions ?? []) {
    if (!Array.isArray(q.options) || q.options.length < 2) out.push(`${q.id}: needs options`);
    else if (!(q.answer >= 0 && q.answer < q.options.length)) out.push(`${q.id}: answer out of range`);
    if (!stopIds.has(q.stop)) out.push(`${q.id}: unknown stop ${q.stop}`);
  }
  return out;
}

export interface TourEntry {
  slug: string;
  file: string;
  title: string;
  lastScore?: string;
  error?: string;
}

export function listTours(toursDir: string): TourEntry[] {
  if (!fs.existsSync(toursDir)) return [];
  const entries: TourEntry[] = [];
  for (const name of fs.readdirSync(toursDir).sort()) {
    const file = tourPath(toursDir, name);
    if (!fs.existsSync(file)) continue;
    try {
      const tour = loadTour(file);
      entries.push({ slug: name, file, title: tour.title, lastScore: lastScore(tour) });
    } catch (e) {
      entries.push({ slug: name, file, title: name, error: (e as Error).message });
    }
  }
  return entries;
}

export function lastScore(tour: Tour): string | undefined {
  const a = tour.attempts?.[tour.attempts.length - 1];
  return a ? `${a.score}/${a.total}` : undefined;
}

export interface LineRange {
  start: number; // 0-based inclusive
  end: number; // 0-based inclusive
  moved: number; // lines shifted from the recorded anchor (0 = exact)
  found: boolean; // false when `text` was given but not found nearby
}

/**
 * Maps an anchor onto the document as it is now. When the recorded line's text no longer matches,
 * looks up to `window` lines either side for it (nearest first) and shifts the range with it.
 */
export function resolveAnchor(lines: readonly string[], anchor: Anchor, window = 80): LineRange {
  const clamp = (n: number) => Math.max(0, Math.min(lines.length - 1, n));
  const start0 = anchor.line - 1;
  const span = Math.max(0, (anchor.endLine ?? anchor.line) - anchor.line);
  const want = anchor.text?.trim();
  const at = (i: number) => i >= 0 && i < lines.length && lines[i].trim() === want;

  if (!want || at(start0)) {
    const s = clamp(start0);
    return { start: s, end: clamp(s + span), moved: 0, found: true };
  }
  for (let d = 1; d <= window; d++) {
    for (const i of [start0 - d, start0 + d]) {
      if (at(i)) return { start: i, end: clamp(i + span), moved: i - start0, found: true };
    }
  }
  const s = clamp(start0);
  return { start: s, end: clamp(s + span), moved: 0, found: false };
}

export function parseSource(source: string): { file: string; line: number } {
  const m = /^(.*):(\d+)$/.exec(source);
  return m ? { file: m[1], line: Number(m[2]) } : { file: source, line: 1 };
}

export function stopIndexOf(tour: Tour, stopId: string): number {
  return Math.max(0, tour.stops.findIndex((s) => s.id === stopId));
}

/** Plumbing stops are walked but never quizzed; the walk order is the stored order. */
export function quizStops(tour: Tour): Stop[] {
  return tour.stops.filter((s) => !s.plumbing);
}
