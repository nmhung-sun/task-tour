// Renders the tour panel from a ViewState (see src/viewModel.ts). Runs in the webview, and under
// node for tests (module.exports.renderApp). Every string from the tour is escaped; `code` spans
// become <code>.
(function () {
  "use strict";

  const LETTERS = ["A", "B", "C", "D", "E", "F"];
  const TYPE = { predict: "Predict", why: "Why", "what-breaks": "What breaks", locate: "Locate" };

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const text = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>");
  const base = (p) => String(p || "").split("/").pop();

  function btn(cmd, label, cls, args, extra) {
    const a = args === undefined ? "" : ` data-args="${esc(JSON.stringify(args))}"`;
    return `<button class="btn ${cls || ""}" data-cmd="${cmd}"${a}${extra || ""}>${label}</button>`;
  }

  function code(src) {
    const lines = String(src).split("\n").map((l) => {
      const t = l.trimStart();
      const cls = t.startsWith("-") ? "del" : t.startsWith("+") ? "ins" : t.startsWith("//") ? "cm" : "";
      return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
    });
    return `<pre>${lines.join("\n")}</pre>`;
  }

  function header(s, o) {
    const prs = s.prs.length ? `<span>PR #${s.prs.join(", #")}</span>` : "";
    const inferred = s.whySource === "inferred" ? `<span class="inferred" title="Reasons were reconstructed from the diff, commits and PR, not from the session that made the change">why: inferred</span>` : "";
    return `${stories(s, o)}<header>
      <div class="meta"><span class="tag">${esc(s.slug)}</span>${prs}<code>${esc(s.branch)}</code>${inferred}<span class="spacer"></span>${themeToggle(s)}</div>
      <h1>${text(s.title)}</h1>
    </header>`;
  }

  const THEMES = { auto: ["◐", "Auto", "light"], light: ["☀", "Light", "dark"], dark: ["☾", "Dark", "auto"] };

  function themeToggle(s) {
    const [icon, name, next] = THEMES[s.theme] || THEMES.auto;
    return `<button class="theme" data-cmd="theme" data-args="${esc(JSON.stringify([next]))}" title="Theme: ${name}. Click for ${THEMES[next][1]}." aria-label="Theme: ${name}">${icon}<span>${name}</span></button>`;
  }

  /** Stories-style progress: stop segments while walking, one segment per question in the quiz. */
  function stories(s, o) {
    let segs;
    let count;
    if (s.phase === "walk") {
      segs = s.stops.map((st, i) => {
        const state = i === s.stopIndex ? `now${o && o.animate ? " grow" : ""}` : st.visited ? "done" : "";
        return seg("goto", [i], state, `Stop ${i + 1}: ${st.title}`, i === s.stopIndex ? st.color : "");
      });
      if (s.total) segs.push(`<i class="gap"></i>`, seg("quiz", undefined, "", "Quiz", "", "quiz"));
      count = `${s.stopIndex + 1}/${s.stops.length}`;
    } else {
      segs = [seg("goto", [s.stops.length - 1], "done", "Back to the tour", "", "tour"), `<i class="gap"></i>`];
      s.questions.forEach((q, i) => {
        const state = q.correct === true ? "ok" : q.correct === false ? "bad" : i === s.qIndex && s.phase === "quiz" ? "now" : "";
        segs.push(seg(null, undefined, state, `Question ${i + 1}`, ""));
      });
      count = s.phase === "quiz" ? `Q ${s.qIndex + 1}/${s.total}` : `${s.score}/${s.total}`;
    }
    return `<nav class="stories" aria-label="Progress">${segs.join("")}<span class="count">${count}</span></nav>`;
  }

  function seg(cmd, args, state, title, color, cls) {
    const style = color ? ` style="--c:${color}"` : "";
    const a = args === undefined ? "" : ` data-args="${esc(JSON.stringify(args))}"`;
    const tag = cmd ? `button data-cmd="${cmd}"${a}` : "span";
    return `<${tag} class="seg ${state} ${cls || ""}"${style} title="${esc(title)}" aria-label="${esc(title)}"></${cmd ? "button" : "span"}>`;
  }

  function stopView(s, o) {
    const i = s.stopIndex;
    const st = s.stops[i];
    const n = s.stops.length;
    const last = i === n - 1;
    const range = st.endLine > st.line ? `${st.line}–${st.endLine}` : `${st.line}`;
    const alts = st.rejected.length
      ? `<ul class="alts">${st.rejected.map((r) => `<li>${text(r)}</li>`).join("")}</ul>`
      : `<p class="empty">No other approach recorded for this stop.</p>`;
    const nav =
      s.returnToQuestion !== null
        ? btn("quiz", `‹ Back to question ${s.returnToQuestion + 1}`, "primary")
        : `${i > 0 ? btn("prev", "‹ Back", "") : ""}${btn("next", last ? (s.total ? "Start the quiz ›" : "Finish ›") : "Next ›", "primary")}${!last && s.total ? btn("quiz", "Skip to quiz", "text") : ""}`;
    return `<article class="card ${o.animate ? "enter" : ""}" style="--c:${st.color}">
      ${s.staleNote && i === 0 ? `<div class="warn">${text(s.staleNote)}</div>` : ""}
      <div class="kicker"><span class="kind" title="${esc(st.kindMeaning)}">${esc(st.kindLabel)}</span>Stop ${i + 1} of ${n}</div>
      <h2 class="ring">${text(st.title)}</h2>
      <button class="file" data-cmd="reveal" title="${esc(st.file)}">${esc(base(st.file))}<span>:${range}</span></button>
      ${st.what ? `<p class="what">${text(st.what)}</p>` : ""}
      ${st.why ? `<div class="why"><h3>Why</h3><p>${text(st.why)}</p></div>` : ""}
      ${st.risk ? `<div class="out"><b>Watch out</b>${text(st.risk)}</div>` : ""}
      ${st.removed ? `<h3>Removed by this change</h3>${code(st.removed)}` : ""}
      ${s.showWhy ? `<h3>Not done this way${s.whySource === "inferred" ? " · inferred" : ""}</h3>${alts}` : `<button class="btn small" data-cmd="why">Why not another way?</button>`}
      ${s.driftNote ? `<p class="note">${text(s.driftNote)}</p>` : ""}
    </article>
    <nav class="bar">${nav}<span class="spacer"></span><span class="keys"><kbd>←</kbd> <kbd>→</kbd></span></nav>
    ${ask(s)}`;
  }

  function quizView(s, o) {
    const k = s.qIndex;
    const q = s.questions[k];
    const answered = q.chosen !== null;
    const opts = q.options
      .map((opt, i) => {
        let cls = "";
        if (answered) cls = i === q.answer ? "right" : i === q.chosen ? "wrong" : "dim";
        if (answered && o.flash && i === q.chosen) cls += q.correct ? " burst" : " shake";
        return `<button class="opt ${cls}" data-cmd="answer" data-args="${esc(JSON.stringify([k, i]))}"${answered ? " disabled" : ""}>
          <b class="letter">${LETTERS[i]}</b><span><strong>${text(opt.label)}</strong><small>${text(opt.description)}</small></span></button>`;
      })
      .join("");
    const stop = s.stops[q.stopIndex];
    const feedback = answered
      ? `<div class="out ${q.correct ? "good" : "bad"} ${o.flash ? "pop" : ""}"><b>${q.correct ? "Correct." : `Not quite. It's ${LETTERS[q.answer]}.`}</b>${text(q.explanation)}</div>`
      : "";
    const nav = answered
      ? `${btn("openSource", "Show me in the code", "", [k])}${q.correct ? "" : btn("revisit", `Revisit stop ${q.stopIndex + 1}`, "", [k])}<span class="spacer"></span>${btn("next", k === s.total - 1 ? "See my score ›" : "Next question ›", "primary")}`
      : `${btn("prev", "‹ Back", "text")}<span class="spacer"></span><span class="keys">Answer with <kbd>A</kbd>–<kbd>D</kbd></span>`;
    return `<article class="card ${o.animate ? "enter" : ""}" style="--c:${stop ? stop.color : "var(--blue)"}">
      <div class="kicker" style="color:var(--ink)">Question ${k + 1} of ${s.total} · ${esc(TYPE[q.type] || q.type)}</div>
      <p class="stem">${text(q.stem)}</p>
      ${q.snippet ? code(q.snippet) : ""}
      <div class="opts">${opts}</div>
      ${feedback}
    </article>
    <nav class="bar">${nav}</nav>`;
  }

  function scoreView(s, o) {
    const pct = s.total ? Math.round((100 * s.score) / s.total) : 0;
    const color = pct >= 80 ? "var(--green)" : pct >= 50 ? "var(--amber)" : "var(--red)";
    const headline = s.score === s.total ? "You've got this change." : pct >= 80 ? "Nearly there." : pct >= 50 ? "Mostly there." : "Worth another pass.";
    const missed = s.missed.length
      ? `<h3>Missed</h3><div class="missed">${s.missed
          .map((i) => {
            const q = s.questions[i];
            return `<div class="item"><div><b>Q${i + 1} · ${esc(TYPE[q.type] || q.type)}</b>${text(q.options[q.answer].label)}: ${text(q.options[q.answer].description)}</div>${btn("revisit", `Stop ${q.stopIndex + 1}`, "small", [i])}</div>`;
          })
          .join("")}</div>`
      : `<p class="what">All ${s.total} correct.</p>`;
    return `<article class="card ${o.animate ? "enter" : ""}">
      <div class="score">
        <div class="donut burst" style="--p:${pct};--sc:${color}"><div><div><b>${s.score}/${s.total}</b><span>${pct}%</span></div></div></div>
        <div><div class="kicker" style="color:${color}">Quiz complete</div><h2>${headline}</h2>${s.logged ? `<p class="note">${text(s.logged)}</p>` : ""}</div>
      </div>
      ${missed}
    </article>
    <nav class="bar">${btn("retake", "Retake quiz", "")}${btn("goto", "Walk it again", "text", [0])}<span class="spacer"></span>${btn("end", "Done", "primary")}</nav>`;
  }

  function ask(s) {
    return `<details class="ask"${s.askedNote ? " open" : ""}><summary>Ask Claude about this stop</summary>
      <textarea id="askText" rows="3" placeholder="e.g. why not keep the last good config?"></textarea>
      ${btn("ask", "Copy question for Claude", "small")} ${s.askedNote ? `<span class="toast">${text(s.askedNote)}</span>` : ""}
    </details>`;
  }

  function renderApp(s, o) {
    o = o || {};
    const body = s.phase === "walk" ? stopView(s, o) : s.phase === "quiz" ? quizView(s, o) : scoreView(s, o);
    return header(s, o) + body;
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { renderApp, esc, text };

  if (typeof acquireVsCodeApi === "function") {
    const vscode = acquireVsCodeApi();
    const app = document.getElementById("app");
    let state = null;

    const key = (s) => (s.phase === "walk" ? `w${s.stopIndex}` : s.phase === "quiz" ? `q${s.qIndex}` : "done");

    window.addEventListener("message", (e) => {
      if (!e.data || e.data.type !== "state") return;
      const next = e.data.state;
      const moved = !state || key(state) !== key(next);
      const flash = !!state && !moved && next.phase === "quiz" && state.questions[next.qIndex].chosen === null && next.questions[next.qIndex].chosen !== null;
      state = next;
      if (next.theme === "light" || next.theme === "dark") document.documentElement.dataset.theme = next.theme;
      else delete document.documentElement.dataset.theme;
      app.innerHTML = renderApp(next, { animate: moved, flash });
      if (moved) window.scrollTo({ top: 0 });
    });

    const send = (cmd, args) => vscode.postMessage({ cmd, args: args || [] });

    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cmd]");
      if (!b || b.disabled) return;
      const args = b.dataset.args ? JSON.parse(b.dataset.args) : [];
      if (b.dataset.cmd === "ask") {
        const t = document.getElementById("askText");
        if (!t || !t.value.trim()) return t && t.focus();
        args.push(t.value.trim());
      }
      send(b.dataset.cmd, args);
    });

    document.addEventListener("keydown", (e) => {
      if (!state || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target && (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT")) return;
      if (e.key === "ArrowRight") send("next");
      else if (e.key === "ArrowLeft") send("prev");
      else if (state.phase === "quiz") {
        const i = "abcdef".indexOf(e.key.toLowerCase());
        const n = "123456".indexOf(e.key);
        const pick = i >= 0 ? i : n;
        const q = state.questions[state.qIndex];
        if (pick >= 0 && pick < q.options.length && q.chosen === null) send("answer", [state.qIndex, pick]);
      } else if (state.phase === "walk" && e.key.toLowerCase() === "w") send("why");
      else return;
      e.preventDefault();
    });

    send("ready");
  }
})();
