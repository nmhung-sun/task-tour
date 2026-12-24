// Pure quiz state + score logging: no `vscode` import.
import * as fs from "node:fs";
import * as path from "node:path";
import { Attempt, Tour } from "./model";

export const LETTERS = ["A", "B", "C", "D", "E", "F"];

export class QuizState {
  readonly answers: (number | null)[];

  constructor(readonly tour: Tour) {
    this.answers = tour.questions.map(() => null);
  }

  answer(q: number, option: number): boolean {
    if (this.answers[q] !== null) return this.isCorrect(q); // first answer counts
    this.answers[q] = option;
    return this.isCorrect(q);
  }

  isAnswered(q: number): boolean {
    return this.answers[q] !== null;
  }

  isCorrect(q: number): boolean {
    return this.answers[q] === this.tour.questions[q].answer;
  }

  get done(): boolean {
    return this.answers.every((a) => a !== null);
  }

  get score(): number {
    return this.answers.filter((_, i) => this.isCorrect(i)).length;
  }

  get missed(): string[] {
    return this.tour.questions.filter((_, i) => this.answers[i] !== null && !this.isCorrect(i)).map((q) => q.id);
  }

  toAttempt(mode: "full" | "quiz", date: string): Attempt {
    return { date, mode, score: this.score, total: this.tour.questions.length, missed: this.missed };
  }
}

const SCORES_HEADER = "| Date | Tour | Branch | Score | Missed |\n| --- | --- | --- | --- | --- |\n";

export function scoreLine(tour: Tour, attempt: Attempt): string {
  const missed = attempt.missed
    .map((id) => {
      const q = tour.questions.find((x) => x.id === id);
      return q ? `${q.id.toUpperCase()} ${q.type}` : id;
    })
    .join(", ");
  return `| ${attempt.date} | ${tour.slug} | ${tour.branch} | ${attempt.score}/${attempt.total} | ${missed || "—"} |\n`;
}

export function appendScore(scoresFile: string, tour: Tour, attempt: Attempt): void {
  fs.mkdirSync(path.dirname(scoresFile), { recursive: true });
  if (!fs.existsSync(scoresFile)) fs.writeFileSync(scoresFile, SCORES_HEADER);
  fs.appendFileSync(scoresFile, scoreLine(tour, attempt));
}

export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
