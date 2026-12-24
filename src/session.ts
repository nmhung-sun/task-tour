// Pure tour navigation: no `vscode` import, so node --test covers every transition.
import { Tour, stopIndexOf } from "./model";
import { QuizState } from "./quiz";

export type Phase = "walk" | "quiz" | "done";

export class TourSession {
  phase: Phase;
  stop = 0;
  q = 0;
  showWhy = false;
  /** Set while a stop is open from a wrong answer; "back" returns to this question. */
  returnToQuestion?: number;
  /** Set once the attempt is written, so revisiting and coming back never logs twice. */
  logged?: string;
  readonly visited = new Set<number>([0]);
  readonly quiz: QuizState;

  constructor(
    readonly tour: Tour,
    readonly mode: "full" | "quiz",
  ) {
    this.quiz = new QuizState(tour);
    this.phase = mode === "quiz" && tour.questions.length ? "quiz" : "walk";
  }

  get hasQuiz(): boolean {
    return this.tour.questions.length > 0;
  }

  /** Returns "finish" when this step completed the quiz and the attempt still has to be logged. */
  next(): "finish" | "end" | undefined {
    if (this.phase === "walk") {
      if (this.returnToQuestion !== undefined) return void this.toQuiz();
      if (this.stop < this.tour.stops.length - 1) return void this.goto(this.stop + 1);
      if (!this.hasQuiz) return "end";
      this.phase = "quiz";
      this.q = this.firstUnanswered();
      return;
    }
    if (this.phase === "quiz") {
      if (!this.quiz.isAnswered(this.q)) return;
      if (this.q < this.tour.questions.length - 1) {
        this.q++;
        return;
      }
      if (!this.quiz.done) {
        this.q = this.firstUnanswered();
        return;
      }
      this.phase = "done";
      return this.logged ? undefined : "finish";
    }
    return;
  }

  prev(): void {
    if (this.phase === "walk" && this.returnToQuestion === undefined && this.stop > 0) this.goto(this.stop - 1);
    else if (this.phase === "quiz" && this.q > 0) this.q--;
    else if (this.phase === "quiz" && this.q === 0 && this.mode === "full") this.goto(this.tour.stops.length - 1);
    else if (this.phase === "done") this.phase = "quiz";
  }

  goto(stop: number): void {
    if (stop < 0 || stop >= this.tour.stops.length) return;
    this.phase = "walk";
    this.stop = stop;
    this.showWhy = false;
    this.returnToQuestion = undefined;
    this.visited.add(stop);
  }

  toggleWhy(): void {
    this.showWhy = !this.showWhy;
  }

  /** "Skip to quiz" from the walk goes to the first open question; from a revisit it returns to that question. */
  toQuiz(): void {
    if (!this.hasQuiz) return;
    if (this.returnToQuestion !== undefined) this.q = this.returnToQuestion;
    else if (this.phase !== "quiz") this.q = this.firstUnanswered();
    this.returnToQuestion = undefined;
    this.phase = "quiz";
  }

  answer(q: number, option: number): boolean {
    if (this.phase !== "quiz" || q !== this.q) return false;
    return this.quiz.answer(q, option);
  }

  revisit(q: number): void {
    const question = this.tour.questions[q];
    if (!question) return;
    this.goto(stopIndexOf(this.tour, question.stop));
    this.q = q;
    this.returnToQuestion = q;
  }

  private firstUnanswered(): number {
    const i = this.quiz.answers.findIndex((a) => a === null);
    return i < 0 ? 0 : i;
  }
}
