// Pure view model sent to the webview: no `vscode` import.
// Answer keys and explanations are only included once a question is answered.
import { Stop, StopKind, Tour, stopIndexOf } from "./model";
import { TourSession } from "./session";

/**
 * Colour = the kind of code at the stop, the same in the panel and the editor. It follows diff
 * conventions: red is the problem or what was removed, and green is what was added. Amber is never
 * a stop colour; it is kept for "watch out" callouts.
 */
export const KINDS: Record<StopKind, { color: string; label: string; meaning: string }> = {
  bug: { color: "#e6261f", label: "Bug", meaning: "Red: where the problem was, or what this change removed." },
  added: { color: "#00a05a", label: "New code", meaning: "Green: code this change adds." },
  changed: { color: "#0a5cff", label: "Changed", meaning: "Blue: existing code that behaves differently now." },
  tests: { color: "#7a3cff", label: "Tests & debug", meaning: "Violet: how the change is checked or observed." },
  plumbing: { color: "#8a93a0", label: "Plumbing", meaning: "Grey: wiring only, no behaviour change." },
};

export function stopKind(stop: Stop | undefined): StopKind {
  if (!stop) return "changed";
  if (stop.kind && stop.kind in KINDS) return stop.kind;
  return stop.plumbing ? "plumbing" : "changed";
}

export function stopColor(tour: Tour, index: number): string {
  return KINDS[stopKind(tour.stops[index])].color;
}

export interface StopVM {
  kind: StopKind;
  kindLabel: string;
  kindMeaning: string;
  title: string;
  what: string;
  why: string;
  risk?: string;
  rejected: string[];
  removed?: string;
  plumbing: boolean;
  color: string;
  file: string;
  line: number;
  endLine: number;
  visited: boolean;
}

export interface QuestionVM {
  type: string;
  stem: string;
  snippet?: string;
  options: { label: string; description: string }[];
  stopIndex: number;
  chosen: number | null;
  answer: number | null;
  correct: boolean | null;
  explanation?: string;
  source?: string;
}

export interface ViewState {
  slug: string;
  title: string;
  branch: string;
  prs: number[];
  whySource: string;
  minutes?: number;
  phase: "walk" | "quiz" | "done";
  stopIndex: number;
  qIndex: number;
  showWhy: boolean;
  returnToQuestion: number | null;
  stops: StopVM[];
  questions: QuestionVM[];
  score: number;
  total: number;
  missed: number[];
  logged: string | null;
  staleNote: string | null;
  driftNote: string | null;
  askedNote: string | null;
  theme: Theme;
}

export type Theme = "auto" | "light" | "dark";

export function asTheme(v: unknown): Theme {
  return v === "light" || v === "dark" ? v : "auto";
}

export interface Notes {
  staleNote?: string;
  driftNote?: string;
  askedNote?: string;
  theme?: Theme;
}

export function buildView(s: TourSession, notes: Notes = {}): ViewState {
  const { tour } = s;
  const stops = tour.stops.map((st: Stop, i): StopVM => ({
    kind: stopKind(st),
    kindLabel: KINDS[stopKind(st)].label,
    kindMeaning: KINDS[stopKind(st)].meaning,
    title: st.title,
    what: st.what,
    why: st.why,
    risk: st.risk || undefined,
    rejected: st.rejected ?? [],
    removed: st.removed || undefined,
    plumbing: !!st.plumbing,
    color: stopColor(tour, i),
    file: st.anchor?.file ?? st.files[0] ?? "",
    line: st.anchor?.line ?? 1,
    endLine: st.anchor?.endLine ?? st.anchor?.line ?? 1,
    visited: s.visited.has(i),
  }));
  const questions = tour.questions.map((q, i): QuestionVM => {
    const chosen = s.quiz.answers[i];
    const answered = chosen !== null;
    return {
      type: q.type,
      stem: q.stem,
      snippet: q.snippet || undefined,
      options: q.options.map((o) => ({ label: o.label, description: o.description })),
      stopIndex: stopIndexOf(tour, q.stop),
      chosen,
      answer: answered ? q.answer : null,
      correct: answered ? chosen === q.answer : null,
      explanation: answered ? q.explanation : undefined,
      source: answered ? q.source : undefined,
    };
  });
  return {
    slug: tour.slug,
    title: tour.title,
    branch: tour.branch,
    prs: tour.prs ?? [],
    whySource: tour.why_source ?? "session",
    minutes: tour.minutes,
    phase: s.phase,
    stopIndex: s.stop,
    qIndex: s.q,
    showWhy: s.showWhy,
    returnToQuestion: s.returnToQuestion ?? null,
    stops,
    questions,
    score: s.quiz.score,
    total: tour.questions.length,
    missed: tour.questions.map((_, i) => i).filter((i) => s.quiz.answers[i] !== null && !s.quiz.isCorrect(i)),
    logged: s.logged ?? null,
    staleNote: notes.staleNote ?? null,
    driftNote: notes.driftNote ?? null,
    askedNote: notes.askedNote ?? null,
    theme: notes.theme ?? "auto",
  };
}
