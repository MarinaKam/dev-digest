/**
 * LLM Message Pattern judge, on the subscription. Binary PASS/FAIL per practice, PASS only with
 * a verbatim evidence quote. The judge defaults to a stronger family than the task to soften
 * single-model self-preference; the structural mitigations (blind + binary + verbatim) do the
 * rest, since on a shared subscription the families overlap.
 */

import { EVAL_JUDGE_MODEL } from "../config.js";
import { runContent } from "../runtime/dispatch.js";

const JUDGE_RUBRIC =
  "You are a strict, blind evaluator. Given an OUTPUT and a list of PRACTICES, judge each " +
  "practice independently.\n" +
  "Rules: (1) exactly PASS or FAIL per practice, no scales. (2) PASS only when a direct " +
  "verbatim quote from the OUTPUT is evidence the practice was met — a keyword is not " +
  "evidence. (3) Reply with ONLY minified JSON:\n" +
  '{"results":[{"n":1,"practice":"<text>","passed":true,"evidence":"<verbatim quote>"}]}\n' +
  "(4) `n` is the number of the practice. Return exactly one result for every practice.";

export interface Verdict {
  results: { practice: string; passed: boolean; evidence: string }[];
  passed: number;
  total: number;
  score: number;
}

/** One result as the judge wrote it; every field may be missing or of the wrong type. */
interface RawResult {
  n?: unknown;
  passed?: unknown;
  evidence?: unknown;
}

/**
 * Best-effort extraction of the verdict array from a judge reply. Cheap non-Anthropic models
 * (DeepSeek, Gemini Flash) wrap the JSON in ```json fences or trail prose after it, and sometimes
 * emit outright invalid JSON. Strip fences, take the outermost braces, and return null on any
 * failure so the caller can retry rather than crash the whole test on a single flaky reply.
 */
function parseVerdict(text: string): RawResult[] | null {
  const unfenced = text.replace(/```(?:json)?/gi, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return null;
  try {
    const obj = JSON.parse(unfenced.slice(start, end + 1));
    return Array.isArray(obj.results) ? obj.results : null;
  } catch {
    return null;
  }
}

/**
 * One result per requested practice, in our order and under our text, or null when the reply
 * does not cover them all. A judge that leaves out a failed practice must not raise the score,
 * and a reworded practice must not become a new one in the statistics.
 */
function completeVerdict(raw: RawResult[] | null, practices: string[]): Verdict["results"] | null {
  if (raw?.length !== practices.length) return null;
  const results = practices.map((practice, i) => {
    const own = raw.filter((r) => Number(r?.n) === i + 1);
    const [result] = own;
    if (own.length !== 1 || typeof result?.passed !== "boolean") return null;
    return { practice, passed: result.passed, evidence: typeof result.evidence === "string" ? result.evidence : "" };
  });
  return results.every((r) => r !== null) ? results : null;
}

/**
 * Judge an output against a list of practices. Model defaults to the stronger judge family.
 *
 * The judge runs on whatever model EVAL_JUDGE_MODEL selects — including cheap ones that
 * occasionally break their own JSON. On an unparseable or incomplete reply we retry ONCE with an
 * explicit correction (a different prompt yields a different completion even at
 * temperature 0); only if that also fails do we surface the error.
 */
export async function llmJudge(output: string, practices: string[], model = EVAL_JUDGE_MODEL): Promise<Verdict> {
  const listed = practices.map((p, i) => `${i + 1}. ${p}`).join("\n");
  const prompt = `${JUDGE_RUBRIC}\n\n## PRACTICES\n${listed}\n\n## OUTPUT\n${output}\n\nReturn the JSON now.`;

  let res = await runContent(prompt, { allowedTools: [], maxTurns: 1, model });
  let results = completeVerdict(parseVerdict(res.text), practices);
  if (!results) {
    const correction =
      `${prompt}\n\nYour previous reply was NOT valid JSON with one result for each of the ${practices.length} ` +
      "practices. Reply with ONLY the minified JSON object matching the schema — no markdown " +
      "fences, no prose before or after.";
    res = await runContent(correction, { allowedTools: [], maxTurns: 1, model });
    results = completeVerdict(parseVerdict(res.text), practices);
  }
  if (!results) throw new Error(`judge returned no complete verdict after retry: ${res.text.slice(0, 200)}`);

  const total = results.length || 1;
  const passed = results.filter((r) => r.passed).length;
  return { results, passed, total, score: passed / total };
}
