#!/usr/bin/env node
// Stopgap renderer: converts a Change Tour tour.json into a CodeTour (.tour) file.
// Usage: node to-codetour.mjs <workspaceRoot> <slug>
//   reads  <workspaceRoot>/.specs/tours/<slug>/tour.json
//   writes <workspaceRoot>/.tours/<slug>.tour
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const [root, slug] = process.argv.slice(2);
if (!root || !slug) {
  console.error("usage: to-codetour.mjs <workspaceRoot> <slug>");
  process.exit(2);
}

const tour = JSON.parse(readFileSync(join(root, ".specs/tours", slug, "tour.json"), "utf8"));

const fence = (code) => "```csharp\n" + code + "\n```";

const steps = tour.stops.map((stop, i) => {
  if (!stop.anchor) throw new Error(`stop ${stop.id} has no anchor`);
  const { file, line, endLine } = stop.anchor;
  if (!existsSync(join(root, file))) throw new Error(`stop ${stop.id}: missing ${file}`);

  const parts = [`### ${i + 1}/${tour.stops.length} · ${stop.title}`, stop.what];
  if (stop.why) parts.push(`**Why:** ${stop.why}`);
  if (stop.risk) parts.push(`⚠️ **Risk:** ${stop.risk}`);
  if (stop.removed) parts.push("**Removed by this change:**\n" + fence(stop.removed));
  if (stop.rejected?.length) {
    const tag = tour.why_source === "inferred" ? " _(inferred)_" : "";
    parts.push(`**Not done this way${tag}:**\n` + stop.rejected.map((r) => `- ${r}`).join("\n"));
  }
  if (i === tour.stops.length - 1) {
    parts.push(`---\n🧠 **Quiz:** ${tour.questions.length} questions. Run \`/tour ${slug} --quiz\` in Claude.`);
  }

  const step = { file, line: endLine ?? line, title: stop.title, description: parts.join("\n\n") };
  if (endLine && endLine > line) {
    step.selection = { start: { line, character: 1 }, end: { line: endLine, character: 200 } };
  }
  return step;
});

const out = {
  $schema: "https://aka.ms/codetour-schema",
  title: `${slug} · ${tour.title}`,
  description: `${tour.stops.length} stops, ~${tour.minutes} min. Branch ${tour.branch}${tour.prs?.length ? `, PR #${tour.prs.join(", #")}` : ""}.`,
  ref: tour.head,
  steps,
};

mkdirSync(join(root, ".tours"), { recursive: true });
const dest = join(root, ".tours", `${slug}.tour`);
writeFileSync(dest, JSON.stringify(out, null, 2) + "\n");
console.log(dest);
