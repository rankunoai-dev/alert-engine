import { z } from "zod/v4";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";

/**
 * Runs the reviewer agents over one change. The Claude client is passed in, so
 * tests can use a fake one.
 *
 * Fails closed: any API error, refusal, cut-off or unreadable answer throws,
 * and the caller treats that as "not approved".
 */
const BLOCKING = ["critical", "high"];

const ReviewSchema = z.object({
  summary: z.string(),
  findings: z.array(
    z.object({
      severity: z.enum(["critical", "high", "medium"]),
      file: z.string(),
      line: z.number(),
      problem: z.string(),
      fix: z.string(),
    }),
  ),
});

const VerifySchema = z.object({
  verdicts: z.array(z.object({ id: z.number(), verdict: z.enum(["confirmed", "minor", "refuted"]), reason: z.string() })),
});

async function ask(client, { model, system, content, schema, who }) {
  const message = await client.beta.messages
    .stream({
      model,
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "high", format: betaZodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content }],
    })
    .finalMessage();
  if (message.stop_reason !== "end_turn") throw new Error(`${who}: no complete answer (${message.stop_reason})`);
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new Error(`${who}: the answer could not be read`);
  }
}

/** reviewers: [{ name, prompt }]. Returns { approved, reviews, blocking, advice, refuted }. */
export async function runReview({ client, model, project, reviewers, verifier, change }) {
  if (!reviewers.length) throw new Error("No reviewers configured");
  const reviews = await Promise.all(
    reviewers.map(async ({ name, prompt }) => ({
      name,
      ...(await ask(client, { model, system: `${project}\n\n${prompt}`, content: change, schema: ReviewSchema, who: name })),
    })),
  );

  const all = reviews.flatMap((r) => r.findings.map((f) => ({ ...f, reviewer: r.name })));
  const candidates = all.filter((f) => BLOCKING.includes(f.severity));
  const advice = all.filter((f) => !BLOCKING.includes(f.severity));
  const blocking = [];
  const refuted = [];

  if (candidates.length) {
    const list = candidates.map((f, id) => ({ id, ...f }));
    const { verdicts } = await ask(client, {
      model,
      system: `${project}\n\n${verifier}`,
      content: `${change}\n\n# Findings to verify\n${JSON.stringify(list, null, 1)}`,
      schema: VerifySchema,
      who: "verifier",
    });
    const byId = new Map(verdicts.map((v) => [v.id, v]));
    candidates.forEach((f, id) => {
      const v = byId.get(id);
      // No verdict counts as confirmed.
      if (v?.verdict === "refuted") refuted.push({ ...f, reason: v.reason });
      else if (v?.verdict === "minor") advice.push(f);
      else blocking.push(f);
    });
  }
  return { approved: blocking.length === 0, reviews, blocking, advice, refuted };
}

export function formatReport({ approved, reviews, blocking, advice, refuted }) {
  const item = (f) => `- **${f.severity}** \`${f.file}:${f.line}\` (${f.reviewer})\n  ${f.problem}\n  Fix: ${f.fix}`;
  return [
    `## Reviewer agents: ${approved ? "approved" : `${blocking.length} blocking problem(s)`}`,
    ...(blocking.length ? ["", "### Must fix", ...blocking.map(item)] : []),
    ...(advice.length ? ["", "### Suggestions (not blocking)", ...advice.map(item)] : []),
    ...(refuted.length ? ["", "### Raised, then ruled out", ...refuted.map((f) => `- \`${f.file}:${f.line}\` ${f.problem} (${f.reason})`)] : []),
    "",
    "### Reviewers",
    ...reviews.map((r) => `- **${r.name}**: ${r.summary}`),
  ].join("\n");
}
