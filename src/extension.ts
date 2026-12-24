import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { execFile } from "node:child_process";
import { Anchor, Tour, TourEntry, listTours, loadTour, parseSource, resolveAnchor, saveTour, tourPath } from "./model";
import { appendScore, today } from "./quiz";
import { TourSession } from "./session";
import { KINDS, Notes, asTheme, buildView, stopColor, stopKind } from "./viewModel";

const THEME_KEY = "changeTour.theme";

interface Active {
  session: TourSession;
  root: string;
  toursDir: string;
  file: string;
  notes: Notes;
}

let active: Active | undefined;
let panel: vscode.WebviewPanel | undefined;
let extUri: vscode.Uri;
let settings: vscode.Memento;
let status: vscode.StatusBarItem;
let tree: ToursTree;
let decorated: vscode.TextEditor | undefined;
const rangeTypes = new Map<string, vscode.TextEditorDecorationType>();
const headTypes = new Map<string, vscode.TextEditorDecorationType>();

export function activate(context: vscode.ExtensionContext): void {
  extUri = context.extensionUri;
  settings = context.globalState;
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.command = "changeTour.focus";
  tree = new ToursTree();

  const reg = (id: string, fn: (...args: any[]) => unknown) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, (...args) => guard(() => fn(...args))));

  reg("changeTour.start", (arg?: string | TourEntry) => start(arg, "full"));
  reg("changeTour.startQuiz", (arg?: string | TourEntry) => start(arg, "quiz"));
  reg("changeTour.next", () => dispatch("next", []));
  reg("changeTour.prev", () => dispatch("prev", []));
  reg("changeTour.why", () => dispatch("why", []));
  reg("changeTour.quiz", () => dispatch("quiz", []));
  reg("changeTour.end", end);
  reg("changeTour.focus", () => panel?.reveal(undefined, false));
  reg("changeTour.refresh", () => tree.refresh());

  context.subscriptions.push(
    status,
    { dispose: () => [...rangeTypes.values(), ...headTypes.values()].forEach((t) => t.dispose()) },
    vscode.window.registerTreeDataProvider("changeTour.tours", tree),
    vscode.window.registerUriHandler({
      handleUri(uri: vscode.Uri) {
        const params = new URLSearchParams(uri.query);
        if (uri.path === "/start") guard(() => start(params.get("slug") ?? undefined, params.get("mode") === "quiz" ? "quiz" : "full"));
      },
    }),
  );

  const watcher = vscode.workspace.createFileSystemWatcher(`**/${toursDirSetting()}/*/tour.json`);
  watcher.onDidChange(() => tree.refresh());
  watcher.onDidCreate(() => tree.refresh());
  watcher.onDidDelete(() => tree.refresh());
  context.subscriptions.push(watcher);
}

export function deactivate(): void {
  panel?.dispose();
}

// ---------------------------------------------------------------- lifecycle

async function start(arg: string | TourEntry | undefined, mode: "full" | "quiz"): Promise<void> {
  let slug = typeof arg === "string" ? arg : arg?.slug;
  if (!slug) {
    const all = allTours();
    if (!all.length) {
      vscode.window.showInformationMessage(`No tours found in ${toursDirSetting()}/ of this workspace.`);
      return;
    }
    const pick = await vscode.window.showQuickPick(
      all.map((e) => ({ label: e.entry.slug, description: e.entry.title, detail: e.entry.lastScore ? `Last score ${e.entry.lastScore}` : "Not taken yet", slug: e.entry.slug })),
      { placeHolder: mode === "quiz" ? "Quiz on which change?" : "Tour which change?" },
    );
    if (!pick) return;
    slug = pick.slug;
  }

  const found = findTour(slug);
  if (!found) {
    vscode.window.showErrorMessage(`Change Tour: no ${toursDirSetting()}/${slug}/tour.json in this workspace.`);
    return;
  }
  const tour = loadTour(found.file);
  clearEditor();
  active = { session: new TourSession(tour, mode), root: found.root, toursDir: found.toursDir, file: found.file, notes: { staleNote: await staleNote(found.root, tour), theme: asTheme(settings.get(THEME_KEY)) } };
  ensurePanel();
  await vscode.commands.executeCommand("setContext", "changeTour.active", true);
  await render();
}

function end(): void {
  clearEditor();
  active = undefined;
  status.hide();
  void vscode.commands.executeCommand("setContext", "changeTour.active", false);
  const p = panel;
  panel = undefined;
  p?.dispose();
}

// ---------------------------------------------------------------- panel

function ensurePanel(): void {
  if (panel) {
    panel.reveal(undefined, false);
    return;
  }
  const media = vscode.Uri.joinPath(extUri, "media");
  panel = vscode.window.createWebviewPanel("changeTour", "Change Tour", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [media],
  });
  panel.iconPath = vscode.Uri.joinPath(media, "station.svg");
  const nonce = crypto.randomBytes(16).toString("base64");
  const css = panel.webview.asWebviewUri(vscode.Uri.joinPath(media, "tour.css"));
  const js = panel.webview.asWebviewUri(vscode.Uri.joinPath(media, "view.js"));
  const src = panel.webview.cspSource;
  panel.webview.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${src} 'unsafe-inline'; font-src ${src}; img-src ${src} data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="${css}"></head>
<body><main id="app" aria-live="polite"></main><script nonce="${nonce}" src="${js}"></script></body></html>`;
  panel.webview.onDidReceiveMessage((m: { cmd: string; args?: unknown[] }) => guard(() => dispatch(m.cmd, m.args ?? [])));
  panel.onDidDispose(() => {
    if (panel) {
      panel = undefined;
      end();
    }
  });
}

async function dispatch(cmd: string, args: unknown[]): Promise<void> {
  const a = active;
  if (!a) return;
  const s = a.session;
  a.notes.askedNote = undefined;
  switch (cmd) {
    case "ready":
      break;
    case "theme":
      a.notes.theme = asTheme(args[0]);
      await settings.update(THEME_KEY, a.notes.theme);
      return post();
    case "next":
      switch (s.next()) {
        case "finish":
          finish(a);
          break;
        case "end":
          return end();
      }
      break;
    case "prev":
      s.prev();
      break;
    case "goto":
      s.goto(Number(args[0]));
      break;
    case "why":
      s.toggleWhy();
      return post();
    case "quiz":
      s.toQuiz();
      break;
    case "answer":
      s.answer(Number(args[0]), Number(args[1]));
      return post();
    case "revisit":
      s.revisit(Number(args[0]));
      break;
    case "openSource":
      return openSource(a, Number(args[0]));
    case "reveal":
      break;
    case "retake":
      return start(s.tour.slug, "quiz");
    case "end":
      return end();
    case "ask":
      await ask(a, String(args[0] ?? ""));
      return post();
    default:
      return;
  }
  await render();
}

/** Moves the editor to the current stop, then refreshes the panel. */
async function render(): Promise<void> {
  const a = active;
  if (!a) return;
  const s = a.session;
  const index = s.phase === "walk" ? s.stop : s.phase === "quiz" ? (buildView(s).questions[s.q]?.stopIndex ?? 0) : -1;
  if (index >= 0) a.notes.driftNote = await point(a, index, s.phase === "walk");
  else clearEditor();
  post();
}

function post(): void {
  const a = active;
  if (!a || !panel) return;
  const s = a.session;
  void panel.webview.postMessage({ type: "state", state: buildView(s, a.notes) });
  panel.title = `Tour · ${s.tour.slug}`;
  status.text =
    s.phase === "walk"
      ? `$(map) ${s.tour.slug} · Stop ${s.stop + 1}/${s.tour.stops.length}`
      : s.phase === "quiz"
        ? `$(mortar-board) ${s.tour.slug} · Q ${s.q + 1}/${s.tour.questions.length}`
        : `$(pass) ${s.tour.slug} · ${s.quiz.score}/${s.tour.questions.length}`;
  status.tooltip = "Change Tour: show the tour panel";
  status.show();
}

// ---------------------------------------------------------------- editor

async function point(a: Active, index: number, walking: boolean): Promise<string | undefined> {
  const stop = a.session.tour.stops[index];
  const anchor: Anchor | undefined = stop.anchor;
  if (!anchor) return undefined;
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(a.root, anchor.file)));
  const editor = await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preserveFocus: true, preview: false });
  const lines = doc.getText().split(/\r?\n/);
  const r = resolveAnchor(lines, anchor);
  const range = new vscode.Range(r.start, 0, r.end, lines[r.end]?.length ?? 0);
  const color = stopColor(a.session.tour, index);

  clearEditor();
  editor.setDecorations(rangeType(color), [range]);
  const kind = KINDS[stopKind(stop)].label;
  const label = walking
    ? `  ${kind} · Stop ${index + 1}/${a.session.tour.stops.length} · ${stop.title}  `
    : `  ${kind} · Question ${a.session.q + 1} is about this code  `;
  editor.setDecorations(headType(color), [{ range: new vscode.Range(r.start, 0, r.start, 0), renderOptions: { after: { contentText: label } } }]);
  decorated = editor;
  editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);

  if (!r.found) return "Couldn't find the original line any more; showing the recorded position.";
  if (r.moved) return `This code moved ${r.moved > 0 ? "down" : "up"} ${Math.abs(r.moved)} lines since the tour was written.`;
  return undefined;
}

function clearEditor(): void {
  if (!decorated) return;
  for (const t of [...rangeTypes.values(), ...headTypes.values()]) decorated.setDecorations(t, []);
  decorated = undefined;
}

function rangeType(color: string): vscode.TextEditorDecorationType {
  let t = rangeTypes.get(color);
  if (!t) {
    t = vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      backgroundColor: `${color}14`,
      borderColor: color,
      borderStyle: "solid",
      borderWidth: "0 0 0 3px",
      overviewRulerColor: color,
      overviewRulerLane: vscode.OverviewRulerLane.Full,
    });
    rangeTypes.set(color, t);
  }
  return t;
}

function headType(color: string): vscode.TextEditorDecorationType {
  let t = headTypes.get(color);
  if (!t) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="5" fill="white" stroke="${color}" stroke-width="3.5"/></svg>`;
    t = vscode.window.createTextEditorDecorationType({
      gutterIconPath: vscode.Uri.parse(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`),
      gutterIconSize: "contain",
      after: {
        margin: "0 0 0 2.5em",
        backgroundColor: color,
        color: "#ffffff",
        fontWeight: "700",
        textDecoration: "none; border-radius: 10px; font-size: 0.85em; padding: 1px 2px;",
      },
    });
    headTypes.set(color, t);
  }
  return t;
}

async function openSource(a: Active, q: number): Promise<void> {
  const { file, line } = parseSource(a.session.tour.questions[q].source);
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(a.root, file)));
  const pos = new vscode.Position(Math.max(0, line - 1), 0);
  const editor = await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preserveFocus: true, preview: true, selection: new vscode.Range(pos, pos) });
  editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
}

// ---------------------------------------------------------------- side effects

function finish(a: Active): void {
  const attempt = a.session.quiz.toAttempt(a.session.mode, today());
  const fresh = loadTour(a.file);
  (fresh.attempts ??= []).push(attempt);
  saveTour(a.file, fresh);
  const scores = path.join(a.toursDir, "scores.md");
  appendScore(scores, a.session.tour, attempt);
  a.session.logged = `Saved to ${path.relative(a.root, scores)}.`;
  tree.refresh();
}

async function ask(a: Active, text: string): Promise<void> {
  const s = a.session;
  if (!text.trim()) return;
  const stop = s.tour.stops[s.stop];
  const fresh = loadTour(a.file);
  (fresh.asked ??= []).push({ date: today(), stop: stop.id, text });
  saveTour(a.file, fresh);
  const where = stop.anchor ? `${stop.anchor.file}:${stop.anchor.line}` : stop.files[0] ?? "";
  await vscode.env.clipboard.writeText(`About the ${s.tour.slug} tour, stop "${stop.title}" (${where}): ${text}`);
  a.notes.askedNote = "Copied. Paste it into Claude.";
}

// ---------------------------------------------------------------- helpers

async function guard(fn: () => unknown): Promise<void> {
  try {
    await fn();
  } catch (e) {
    vscode.window.showErrorMessage(`Change Tour: ${(e as Error).message}`);
  }
}

function toursDirSetting(): string {
  return vscode.workspace.getConfiguration("changeTour").get<string>("toursDir", ".specs/tours");
}

function allTours(): { root: string; toursDir: string; entry: TourEntry }[] {
  const out: { root: string; toursDir: string; entry: TourEntry }[] = [];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const toursDir = path.join(folder.uri.fsPath, toursDirSetting());
    for (const entry of listTours(toursDir)) out.push({ root: folder.uri.fsPath, toursDir, entry });
  }
  return out;
}

function findTour(slug: string): { root: string; toursDir: string; file: string } | undefined {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const toursDir = path.join(folder.uri.fsPath, toursDirSetting());
    const file = tourPath(toursDir, slug);
    if (fs.existsSync(file)) return { root: folder.uri.fsPath, toursDir, file };
  }
  return undefined;
}

function staleNote(root: string, tour: Tour): Promise<string | undefined> {
  return new Promise((resolve) => {
    if (!tour.head) return resolve(undefined);
    execFile("git", ["rev-parse", "HEAD"], { cwd: root }, (err, stdout) => {
      const head = stdout?.trim();
      if (err || !head || head.startsWith(tour.head!) || tour.head!.startsWith(head)) return resolve(undefined);
      resolve(`This tour was written at \`${tour.head!.slice(0, 9)}\`; your branch is now at \`${head.slice(0, 9)}\`. Lines may have moved.`);
    });
  });
}

class ToursTree implements vscode.TreeDataProvider<TourEntry> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  refresh(): void {
    this.changed.fire();
  }

  getChildren(): TourEntry[] {
    return allTours().map((t) => t.entry);
  }

  getTreeItem(e: TourEntry): vscode.TreeItem {
    const item = new vscode.TreeItem(e.slug);
    item.description = e.error ? "invalid" : e.lastScore ? `last ${e.lastScore}` : "not taken";
    item.tooltip = e.error ?? e.title;
    item.iconPath = new vscode.ThemeIcon(e.error ? "warning" : e.lastScore ? "pass" : "map");
    item.contextValue = e.error ? "broken" : "tour";
    if (!e.error) item.command = { command: "changeTour.start", title: "Start Tour", arguments: [e.slug] };
    return item;
  }
}
